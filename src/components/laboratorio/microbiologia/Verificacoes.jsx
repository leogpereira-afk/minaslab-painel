// Cadernos de verificação — precisão da duplicata (FM-LAB-029 e FM-LAB-030).
// Substituem as abas VERIFICAÇÃO UFC, NMP, P-A e ENDOTOXINA das planilhas.
// Cada lançamento com duplicata vira uma linha aqui, sozinho: D1 e D2 saem do
// próprio lançamento (nada é redigitado) e o RLog é comparado ao limite da versão
// do parâmetro (≤ limite = aceito; alerta a partir de 80% do limite).

import { Paginacao } from "../qualidade/comum.jsx";
import { usePagina } from "./paginas.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Segmented, CarregandoModulo, ErroModulo, Empty } from "../../ui.jsx";
import { dataHora } from "../../../lib/laboratorioEntradas.js";
import { baixarPlanilha } from "../../../lib/planilha.js";
import { MATRIZES, VERIFICACOES, nomeMatriz, CRITERIO_PRECISAO_2026 } from "../../../../supabase/functions/_shared/mb-regras.mjs";
import CartaControle from "./CartaControle.jsx";
import { lerVerificacoes } from "../../../services/microbiologia.js";

const fmt = (v, casas = 3) => (v === null || v === undefined || v === "" ? "—" : typeof v === "number" ? v.toFixed(casas).replace(".", ",") : String(v));
const num = (v) => (typeof v === "number" ? String(v).replace(".", ",") : v ?? "—");
const COR = { ACEITO: "bg-emerald-50 text-emerald-800", "INACEITÁVEL": "bg-red-100 text-red-800", "NÃO APLICÁVEL": "bg-slate-100 text-slate-600", "LIMITE A DEFINIR": "bg-amber-50 text-amber-900" };

export default function Verificacoes({ ano }) {
  const [linhas, setLinhas] = useState(null);
  const [erro, setErro] = useState("");
  const [matriz, setMatriz] = useState("AGUA");
  const [tipo, setTipo] = useState("UFC");
  const [parecer, setParecer] = useState("");
  const [ver, setVer] = useState("carta"); // carta | tabela
  const carregar = useCallback(() => { setErro(""); setLinhas(null); lerVerificacoes(ano).then(setLinhas).catch((e) => setErro(e.message)); }, [ano]);
  useEffect(() => { carregar(); }, [carregar]);

  const daMatriz = useMemo(() => (linhas || []).filter((l) => l.matriz === matriz), [linhas, matriz]);
  const lista = useMemo(() => daMatriz.filter((l) => l.tipo === tipo && (!parecer || l.parecer === parecer || (parecer === "ALERTA" && l.alerta))), [daMatriz, tipo, parecer]);
  const pag = usePagina(lista);
  const doTipo = daMatriz.filter((l) => l.tipo === tipo);
  const conta = (p) => doTipo.filter((l) => l.parecer === p).length;
  const v = VERIFICACOES[tipo];

  if (erro) return <ErroModulo mensagem={erro} aoTentar={carregar} />;
  if (!linhas) return <CarregandoModulo />;

  const baixar = () => baixarPlanilha({
    nome: `verificacao-${tipo.toLowerCase()}-${matriz.toLowerCase()}-${ano}`,
    titulo: `${v.nome} · ${nomeMatriz(matriz)} · ${ano} (${v.formulario})`,
    colunas: (v.quantitativa
      ? [["c0", "Data"], ["c1", "Método"], ["c2", "OS"], ["c3", "Amostra"], ["c4", "D1"], ["c5", "D2"], ["c6", "L1"], ["c7", "L2"], ["c8", "RLog"], ["c9", "Limite"], ["c10", "Parecer"], ["c13", "Observação"], ["c11", "Analista"], ["c12", "Aprovação"]]
      : [["c0", "Data"], ["c1", "Método"], ["c2", "OS"], ["c3", "Amostra"], ["c4", "D1"], ["c5", "D2"], ["c10", "Parecer"], ["c13", "Observação"], ["c11", "Analista"], ["c12", "Aprovação"]])
      .map(([chave, rotulo]) => ({ chave, rotulo, tipo: "texto" })),
    linhas: lista.map((l) => ({ c0: dataHora(l.data), c1: l.metodo, c2: l.os, c3: l.amostra, c4: num(l.d1), c5: num(l.d2), c6: fmt(l.l1), c7: fmt(l.l2), c8: fmt(l.rlog), c9: l.limite === null ? "a definir" : num(l.limite), c10: l.parecer, c13: l.observacao || "", c11: l.analista, c12: l.aprovacao })),
  });

  return (
    <section className="space-y-3">
      <p className="text-sm text-slate-600">Precisão da duplicata, como as abas VERIFICAÇÃO das planilhas. Cada lançamento marcado como duplicata entra aqui sozinho: D1 e D2 saem do próprio lançamento, sem redigitar.</p>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Segmented opcoes={MATRIZES.filter((m) => m.id !== "MEIOS").map((m) => ({ valor: m.id, rotulo: `${m.nome} · ${(linhas || []).filter((l) => l.matriz === m.id).length}` }))} valor={matriz} onChange={setMatriz} />
          <Segmented opcoes={Object.values(VERIFICACOES).map((x) => ({ valor: x.id, rotulo: `${x.nome.replace("Verificação ", "")} · ${daMatriz.filter((l) => l.tipo === x.id).length}` }))} valor={tipo} onChange={(t) => { setTipo(t); setParecer(""); }} />
        </div>
        <div className="flex gap-2">
          <Segmented opcoes={[{ valor: "carta", rotulo: "Carta controle" }, { valor: "tabela", rotulo: "Tabela" }]} valor={ver} onChange={setVer} />
          <button type="button" className="btn-outline inline-flex h-10 items-center gap-1.5" disabled={!lista.length} onClick={baixar}><Download size={15} aria-hidden="true" />Baixar planilha</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-slate-800">{v.nome} · {nomeMatriz(matriz)} · {ano}</span>
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{v.formulario}</span>
        <span className="text-xs text-slate-500">{v.quantitativa ? "RLog = |log D1 − log D2|; aceito se ≤ limite do parâmetro" : "Aceito se D1 = D2"}</span>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        {[["", `${doTipo.length} duplicata(s)`, "bg-white"], ["ACEITO", `${conta("ACEITO")} aceita(s)`, "bg-emerald-50 text-emerald-800"], ["INACEITÁVEL", `${conta("INACEITÁVEL")} inaceitável(is)`, "bg-red-50 text-red-800"],
          ...(v.quantitativa ? [["ALERTA", `${doTipo.filter((l) => l.alerta).length} em alerta (≥ 80%)`, "bg-amber-50 text-amber-900"], ["NÃO APLICÁVEL", `${conta("NÃO APLICÁVEL")} não aplicável(is)`, "bg-slate-50 text-slate-600"]] : [])]
          .map(([k, t, c]) => (
            <button key={k || "todas"} type="button" aria-pressed={parecer === k} onClick={() => setParecer(k)}
              className={`rounded-xl border px-3 py-1.5 ${c} ${parecer === k ? "ring-2 ring-brand" : ""}`}>{t}</button>
          ))}
      </div>

      {ver === "carta" && !!doTipo.length && (
        <CartaControle linhas={doTipo} quantitativa={v.quantitativa} titulo={`${v.nome.replace("Verificação ", "Carta controle · ")} · ${nomeMatriz(matriz)} · ${ano}`}
          limiteVigente={doTipo.find((l) => l.limite != null)?.limite ?? CRITERIO_PRECISAO_2026[tipo] ?? null} />
      )}
      {ver === "carta" ? null : !lista.length ? <Empty>Nenhuma duplicata {doTipo.length ? "com esse filtro" : `de ${v.nome.replace("Verificação ", "")} em ${nomeMatriz(matriz)} em ${ano}`}. Marque “Amostra em duplicata” ao lançar.</Empty> : (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {["Data", "Método", "OS · amostra", "D1", "D2", ...(v.quantitativa ? ["L1", "L2", "RLog", "Limite"] : []), "Parecer", "Observação", "Analista", "Aprovação"].map((h) => <th key={h} scope="col" className="px-3 py-2.5 font-semibold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {pag.itens.map((l) => (
                <tr key={l.id} className="border-t">
                  <td className="whitespace-nowrap px-3 py-2.5">{dataHora(l.data)}</td>
                  <td className="px-3 py-2.5">{l.metodo}</td>
                  <th scope="row" className="whitespace-nowrap px-3 py-2.5 text-left font-semibold">{l.os} · {l.amostra}</th>
                  <td className="px-3 py-2.5">{num(l.d1)}</td>
                  <td className="px-3 py-2.5">{num(l.d2)}</td>
                  {v.quantitativa && <>
                    <td className="px-3 py-2.5">{fmt(l.l1)}</td>
                    <td className="px-3 py-2.5">{fmt(l.l2)}</td>
                    <td className={`px-3 py-2.5 font-semibold ${l.parecer === "INACEITÁVEL" ? "text-red-700" : l.alerta ? "text-amber-700" : ""}`}>{fmt(l.rlog)}</td>
                    <td className="px-3 py-2.5">{l.limite === null ? <span className="text-amber-700">a definir</span> : num(l.limite)}</td>
                  </>}
                  <td className="px-3 py-2.5"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${COR[l.parecer] || "bg-slate-100"}`}>{l.parecer.toLowerCase()}</span>
                    {l.alerta && <span className="ml-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">alerta</span>}
                    {l.nc && <span className="ml-1 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">{l.nc}</span>}
                    {l.motivo && <span className="block text-[11px] text-slate-500">{l.motivo}</span>}</td>
                  <td className="max-w-[220px] px-3 py-2.5 text-xs text-slate-600">{l.observacao || "—"}</td>
                  <td className="px-3 py-2.5">{l.analista}</td>
                  <td className="px-3 py-2.5">{l.aprovacao || <span className="text-amber-700">aguardando</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
            <Paginacao total={pag.total} pagina={pag.pagina} setPagina={pag.setPagina} porPagina={pag.porPagina} />
        </div>
      )}
    </section>
  );
}
