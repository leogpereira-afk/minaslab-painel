// "Nº da(s) amostra(s)" como lista: cada amostra é uma etiqueta.
// Digita 4426/2026, 4426 (vale o ano do recebimento) ou o código inteiro
// AM00004426/2026 e clica em Adicionar (ou Enter). Vários de uma vez: "4426 4427".
// Amostra que veio da Ficha de Coleta mostra os parâmetros, marcados interno/externo.

import { useState } from "react";
import { Plus, X, FlaskConical } from "lucide-react";
import { normalizarAmostra, mesclarAmostras } from "../../lib/fichaColeta.js";

export default function CampoAmostras({ lista, textoAntigo, ano, onChange, desabilitado }) {
  const [digitado, setDigitado] = useState("");
  const [erro, setErro] = useState("");
  const [aberta, setAberta] = useState(null);
  const adicionar = () => {
    const partes = digitado.split(/[\s,;]+/).filter(Boolean);
    if (!partes.length) return;
    const novas = [], ruins = [];
    for (const p of partes) { const a = normalizarAmostra(p, ano); if (a) novas.push(a); else ruins.push(p); }
    if (novas.length) onChange(mesclarAmostras(lista, novas));
    setErro(ruins.length ? `Não entendi: ${ruins.join(", ")}. Use 4426/2026, 4426 ou AM00004426/2026.` : "");
    setDigitado(ruins.join(" "));
  };
  const remover = (numero) => onChange(lista.filter((a) => a.numero !== numero));
  const comParametros = lista.filter((a) => a.parametros?.length);
  return (
    <div className="sm:col-span-2">
      <span className="label">Nº da(s) amostra(s) {lista.length ? <span className="font-normal text-slate-400">· {lista.length} amostra(s)</span> : null}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {lista.map((a) => (
          <span key={a.numero} title={a.codigo} className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 py-0.5 pl-2.5 pr-1 text-xs font-semibold text-sky-900">
            {a.numero}
            {a.parametros?.length > 0 && (
              <button type="button" className="rounded-full px-1 text-[10px] font-normal text-sky-700 underline-offset-2 hover:underline"
                aria-expanded={aberta === a.numero} onClick={() => setAberta(aberta === a.numero ? null : a.numero)}>
                {a.parametros.length} parâm.
              </button>
            )}
            {!desabilitado && (
              <button type="button" className="rounded-full p-0.5 text-sky-700 hover:bg-sky-100" onClick={() => remover(a.numero)} aria-label={`Tirar a amostra ${a.numero}`}><X size={12} /></button>
            )}
          </span>
        ))}
        {!desabilitado && (
          <span className="inline-flex items-center gap-1">
            <input className="input h-9 w-44 py-1 text-sm" placeholder="4426/2026" value={digitado} aria-label="Número da amostra"
              onChange={(e) => { setErro(""); setDigitado(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); adicionar(); } }} />
            <button type="button" className="btn-outline h-9 px-2.5 py-1 text-xs" onClick={adicionar}><Plus size={13} aria-hidden="true" />Adicionar</button>
          </span>
        )}
        {desabilitado && !lista.length && <span className="text-sm text-slate-500">{textoAntigo || "—"}</span>}
      </div>
      {erro && <span role="alert" className="mt-1 block text-[11px] text-bad-700">{erro}</span>}
      {!desabilitado && !erro && <span className="mt-1 block text-[11px] text-slate-400">Digite o número (4426/2026 ou só 4426) ou o código inteiro e clique em Adicionar. Para várias: 4426 4427.</span>}
      {aberta && comParametros.filter((a) => a.numero === aberta).map((a) => (
        <div key={a.numero} className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <p className="flex items-center gap-1.5 font-semibold text-slate-700"><FlaskConical size={13} aria-hidden="true" />{a.codigo}{a.descricao ? ` · ${a.descricao}` : ""}{a.matriz ? ` · ${a.matriz}` : ""}</p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {a.parametros.map((p) => (
              <li key={p.nome} className={`rounded-full px-2 py-0.5 ${p.interno === false ? "bg-orange-50 text-orange-800" : p.interno ? "bg-teal-50 text-teal-800" : "bg-slate-200 text-slate-700"}`}>
                {p.nome} <span className="opacity-70">· {p.interno === false ? "externo" : p.interno ? "interno" : "sem índice"}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
