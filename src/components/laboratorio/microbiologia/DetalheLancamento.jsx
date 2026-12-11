// Um lançamento do caderno: leituras, resultado, conferência, duplicata, revisões
// e trilha de auditoria. Daqui o aprovador aprova e quem pode corrige.

import { useState } from "react";
import { Modal } from "../../ui.jsx";
import { dataHora } from "../../../lib/laboratorioEntradas.js";
import { STATUS, MIN_JUSTIFICATIVA } from "../../../../supabase/functions/_shared/mb-regras.mjs";
import { aprovarLancamento, lerTrilha } from "../../../services/microbiologia.js";

const ROTULO_CAMPO = {
  os: "OS", amostra: "Amostra", incubadoEm: "Incubação", lidoEm: "Leitura", leituras: "Leituras", duplicata: "Duplicata", leiturasDuplicata: "Leituras da duplicata",
  branco: "Branco", controlePositivo: "Controle positivo", controleNegativo: "Controle negativo", cepas: "Cepas", lotes: "Lote do meio",
  equipamentos: "Equipamentos", observacao: "Observação", justificativa: "Justificativa", resultado: "Resultado",
};
const ACAO = { LANCOU: "Lançou", CORRIGIU: "Corrigiu", APROVOU: "Aprovou" };
const POT = { 1: "10⁰", 0.1: "10⁻¹", 0.01: "10⁻²", 0.001: "10⁻³" };
// Leituras em texto de gente (não JSON): "A", "12 col. / 100 mL", "10⁰: 5 e 3 · 10⁻¹: 0 e 0", "tubos 5-5-2"…
function textoLeituras(l) {
  if (!l || typeof l !== "object") return "—";
  if (l.resultado) return l.resultado === "P" ? "Presença (P)" : "Ausência (A)";
  if (Array.isArray(l.diluicoes) && l.diluicoes[0]?.placas) return l.diluicoes.map((d) => `${POT[d.fator] || `× ${d.fator}`}: ${(d.placas || []).join(" e ")}`).join(" · ") + (l.volume ? ` · ${l.volume} mL` : "");
  if (Array.isArray(l.diluicoes)) return l.diluicoes.map((d) => `${d.nome}: ${d.d1}/${d.d2}`).join(" · ");
  if (Array.isArray(l.series)) return `tubos ${l.series.join("-")}`;
  if ("colonias" in l) return `${l.colonias} col.${l.volume ? ` / ${l.volume} mL` : ""}`;
  const meio = ["produtividade", "seletividade", "especificidade", "esterilidade"].filter((k) => k in l);
  if (meio.length) return meio.map((k) => `${k}: ${l[k]}`).join(" · ");
  return "—";
}
const valorTexto = (v, campo) => (v === null || v === undefined || v === "" ? "—"
  : ["leituras", "leiturasDuplicata"].includes(campo) ? textoLeituras(v)
    : Array.isArray(v) ? v.join(", ") || "—"
      : typeof v === "object" ? (v.texto ?? "—") : v === true ? "sim" : v === false ? "não" : String(v));

export default function DetalheLancamento({ lancamento: l, parametro: p, unidade, sou, usuario, somenteLeitura, aoFechar, aoCorrigir, aoAtualizado }) {
  const [parecer, setParecer] = useState("");
  const [trilha, setTrilha] = useState(null);
  const [erro, setErro] = useState("");
  const [gravando, setGravando] = useState(false);
  const souAutor = l.analista === usuario || l.corrigidoPor === usuario; // quem lançou ou corrigiu não aprova
  const podeAprovar = !somenteLeitura && sou.aprovador && l.status !== "APROVADO" && (!souAutor || sou.direcao);
  const podeCorrigir = !somenteLeitura && (sou.aprovador || (l.analista === usuario && l.status !== "APROVADO"));
  const st = STATUS[l.status] || { rotulo: l.status, classe: "bg-slate-100" };
  const aprovar = async () => {
    setGravando(true); setErro("");
    try { aoAtualizado(await aprovarLancamento(l.id, parecer)); } catch (e) { setErro(e.message); } finally { setGravando(false); }
  };
  const v = l.verificacao;
  return (
    <Modal titulo={`${p.nome} · amostra ${l.amostra}`} aberto aoFechar={aoFechar} largura="max-w-2xl">
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.classe}`}>{st.rotulo}</span>
          {l.temAlerta && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800">Com alerta</span>}
          {l.revisao > 0 && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">Corrigido {l.revisao}×</span>}
          {l.ncCodigo && <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">{l.ncCodigo}</span>}
        </div>
        <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-slate-500">OS · amostra</dt><dd>{l.os} · {l.amostra} <span className="text-slate-400">{l.codigoAmostra}</span></dd>
          <dt className="text-slate-500">Resultado</dt><dd className="font-bold">{l.resultado?.texto} {unidade}</dd>
          <dt className="text-slate-500">Leituras</dt><dd>{textoLeituras(l.leituras)}{l.duplicata && l.leiturasDuplicata ? ` · duplicata: ${textoLeituras(l.leiturasDuplicata)}` : ""}</dd>
          <dt className="text-slate-500">Incubação → leitura</dt><dd>{dataHora(l.incubadoEm)} → {dataHora(l.lidoEm)}</dd>
          {l.branco && <><dt className="text-slate-500">Branco · controles</dt><dd>{l.branco === "A" ? "sem crescimento" : "COM crescimento"} · C+ {l.controlePositivo?.toLowerCase()} · C− {l.controleNegativo?.toLowerCase()}</dd></>}
          <dt className="text-slate-500">Lote · cepas</dt><dd>{l.lotes || "—"}{l.cepas ? ` · ${l.cepas}` : ""}</dd>
          <dt className="text-slate-500">Equipamentos</dt><dd>{(l.equipamentos || []).join(", ") || "—"}</dd>
          {v && <><dt className="text-slate-500">Duplicata</dt><dd>D1 {valorTexto(v.d1)} · D2 {valorTexto(v.d2)}{v.rlog !== undefined ? ` · RLog ${String(v.rlog).replace(".", ",")}` : ""} → <b>{v.parecer}</b>{v.alerta ? " (≥ 80% do limite)" : ""}</dd></>}
          {l.justificativa && <><dt className="text-slate-500">Justificativa</dt><dd>{l.justificativa}</dd></>}
          {l.observacao && <><dt className="text-slate-500">Observação</dt><dd>{l.observacao}</dd></>}
          <dt className="text-slate-500">Analista</dt><dd>{l.analistaNome || l.analista} · {new Date(l.lancadoEm).toLocaleString("pt-BR")}</dd>
          {l.aprovadoPor && <><dt className="text-slate-500">Aprovação</dt><dd>{l.aprovadoPorNome || l.aprovadoPor} · {new Date(l.aprovadoEm).toLocaleString("pt-BR")}{l.parecerAprovacao ? ` · “${l.parecerAprovacao}”` : ""}</dd></>}
        </dl>
        {l.revisoes?.length > 0 && (
          <details className="rounded-xl border border-slate-200 px-3 py-2">
            <summary className="cursor-pointer font-semibold">Correções ({l.revisoes.length})</summary>
            <ul className="mt-2 space-y-2 text-xs">
              {[...l.revisoes].reverse().map((r, i) => (
                <li key={i}><b>{r.por}</b> · {new Date(r.em).toLocaleString("pt-BR")} · motivo: {r.motivo}
                  <span className="block text-slate-500">Antes: {Object.entries(r.antes || {}).map(([k, x]) => `${ROTULO_CAMPO[k] || k}: ${valorTexto(x, k)}`).join(" · ")}</span></li>
              ))}
            </ul>
          </details>
        )}
        <div>
          {trilha === null
            ? <button type="button" className="btn-ghost text-xs" onClick={() => lerTrilha(l.id).then(setTrilha).catch((e) => setErro(e.message))}>Ver trilha de auditoria</button>
            : (
              <ul className="space-y-1 rounded-xl border border-slate-200 p-3 text-xs">
                {trilha.map((t) => <li key={t.id}><span className="text-slate-400">{new Date(t.em).toLocaleString("pt-BR")}</span> · <b>{t.por}</b> · {ACAO[t.acao] || t.acao}{t.campo ? ` ${ROTULO_CAMPO[t.campo] || t.campo}: ${valorTexto(t.antes, t.campo)} → ${valorTexto(t.depois, t.campo)}` : ""}{t.motivo ? ` (${t.motivo})` : ""}</li>)}
                {!trilha.length && <li className="text-slate-500">Sem registros.</li>}
              </ul>
            )}
        </div>
        {podeAprovar && (
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
            <label className="block"><span className="label">Parecer da aprovação{l.temAlerta ? " *" : ""}</span>
              <textarea className="input min-h-[56px] py-2" value={parecer} onChange={(e) => setParecer(e.target.value)} placeholder={l.temAlerta ? "Obrigatório: o lançamento tem alerta" : "Opcional"} /></label>
            {v?.parecer === "INACEITÁVEL" && <p className="text-xs text-rose-800">Ao aprovar, abre uma não conformidade na Qualidade (duplicata inaceitável).</p>}
          </div>
        )}
        {!somenteLeitura && sou.aprovador && l.status !== "APROVADO" && souAutor && !sou.direcao && (
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Você {l.corrigidoPor === usuario ? "corrigiu" : "lançou"} este resultado: a aprovação fica com outro aprovador.</p>
        )}
        {erro && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{erro}</div>}
        <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
          <button type="button" className="btn-outline" onClick={aoFechar}>Fechar</button>
          {podeCorrigir && <button type="button" className="btn-outline" onClick={() => aoCorrigir(l)}>Corrigir</button>}
          {podeAprovar && <button type="button" className="btn-primary" disabled={gravando || (l.temAlerta && parecer.trim().length < MIN_JUSTIFICATIVA)} onClick={aprovar}>{gravando ? "Aprovando…" : "Aprovar"}</button>}
        </div>
      </div>
    </Modal>
  );
}
