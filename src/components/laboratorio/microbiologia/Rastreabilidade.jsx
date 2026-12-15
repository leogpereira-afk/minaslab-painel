// Rastreabilidade da Microbiologia — tela própria, fora do lançamento.
// Tudo que foi lançado, alterado (com valor anterior → novo e o motivo), aprovado
// e configurado, num período. Filtros por pessoa, ação, matriz e amostra, e a
// planilha para auditoria. Vem da trilha mb_auditoria, que só recebe inserções.

import { Paginacao } from "../qualidade/comum.jsx";
import { usePagina } from "./paginas.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { CarregandoModulo, ErroModulo, Empty } from "../../ui.jsx";
import { baixarPlanilha } from "../../../lib/planilha.js";
import { MATRIZES, nomeMatriz } from "../../../../supabase/functions/_shared/mb-regras.mjs";
import { lerRastreabilidade } from "../../../services/microbiologia.js";
import { ROTULO_CAMPO, ACOES, valorTexto } from "./rotulos.js";

const hoje = () => { const d = new Date(Date.now() - 3 * 3600e3); return d.toISOString().slice(0, 10); };
const inicioMes = () => `${hoje().slice(0, 7)}-01`;
const quando = (iso) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const COR = { LANCOU: "bg-sky-50 text-sky-800", CORRIGIU: "bg-amber-50 text-amber-900", APROVOU: "bg-emerald-50 text-emerald-800" };

function detalhe(e) {
  if (e.acao === "CORRIGIU") return `${ROTULO_CAMPO[e.campo] || e.campo || "—"}: ${valorTexto(e.antes, e.campo)} → ${valorTexto(e.depois, e.campo)}`;
  if (e.acao === "LANCOU") return e.resultado ? `Resultado: ${e.resultado}` : "";
  if (e.acao === "APROVOU") return e.nc ? `Abriu ${e.nc}` : "";
  return e.mudanca || "";
}

export default function Rastreabilidade() {
  const [de, setDe] = useState(inicioMes);
  const [ate, setAte] = useState(hoje);
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [f, setF] = useState({ pessoa: "", acao: "", matriz: "", busca: "" });
  const carregar = useCallback(() => { setErro(""); setD(null); lerRastreabilidade(de, ate).then(setD).catch((e) => setErro(e.message)); }, [de, ate]);
  useEffect(() => { carregar(); }, [carregar]);

  const pessoas = useMemo(() => [...new Map((d?.itens || []).map((e) => [e.por, e.porNome])).entries()], [d]);
  const lista = useMemo(() => {
    const t = f.busca.trim().toLowerCase();
    return (d?.itens || []).filter((e) => (!f.pessoa || e.por === f.pessoa) && (!f.acao || e.acao === f.acao) && (!f.matriz || e.matriz === f.matriz)
      && (!t || [e.os, e.amostra, e.caderno, e.motivo].join(" ").toLowerCase().includes(t)));
  }, [d, f]);
  const pag = usePagina(lista);
  const set = (k) => (ev) => setF((x) => ({ ...x, [k]: ev.target.value }));

  const baixar = () => baixarPlanilha({
    nome: `rastreabilidade-microbiologia-${de}-a-${ate}`,
    titulo: `Rastreabilidade · Microbiologia · ${de.split("-").reverse().join("/")} a ${ate.split("-").reverse().join("/")}`,
    colunas: [["c0", "Data e hora"], ["c1", "Pessoa"], ["c2", "Ação"], ["c3", "Caderno"], ["c4", "OS"], ["c5", "Amostra"], ["c6", "O que mudou / resultado"], ["c7", "Motivo / parecer"]]
      .map(([chave, rotulo]) => ({ chave, rotulo, tipo: "texto" })),
    linhas: lista.map((e) => ({ c0: quando(e.em), c1: e.porNome, c2: ACOES[e.acao] || e.acao, c3: e.caderno, c4: e.os, c5: e.amostra, c6: detalhe(e) || null, c7: e.motivo })),
  });

  return (
    <section className="space-y-3">
      <p className="text-sm text-slate-600">Quem lançou, alterou e aprovou cada resultado, com o valor anterior e o motivo. Os registros não podem ser alterados nem apagados.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block"><span className="label">De</span><input type="date" className="input h-10 py-1.5" value={de} max={ate} onChange={(e) => setDe(e.target.value)} /></label>
        <label className="block"><span className="label">Até</span><input type="date" className="input h-10 py-1.5" value={ate} min={de} onChange={(e) => setAte(e.target.value)} /></label>
        <label className="block"><span className="label">Pessoa</span>
          <select className="input h-10 py-1.5" value={f.pessoa} onChange={set("pessoa")}><option value="">Todas</option>{pessoas.map(([u, n]) => <option key={u} value={u}>{n}</option>)}</select></label>
        <label className="block"><span className="label">Ação</span>
          <select className="input h-10 py-1.5" value={f.acao} onChange={set("acao")}><option value="">Todas</option>{Object.entries(ACOES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label className="block"><span className="label">Matriz</span>
          <select className="input h-10 py-1.5" value={f.matriz} onChange={set("matriz")}><option value="">Todas</option>{MATRIZES.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>
        <label className="block"><span className="label">OS, amostra ou motivo</span><input className="input h-10 w-52 py-1.5" value={f.busca} onChange={set("busca")} /></label>
        <button type="button" className="btn-outline inline-flex h-10 items-center gap-1.5" disabled={!lista.length} onClick={baixar}><Download size={15} aria-hidden="true" />Baixar planilha</button>
      </div>
      {erro && <ErroModulo mensagem={erro} aoTentar={carregar} />}
      {!erro && !d && <CarregandoModulo />}
      {d && !lista.length && <Empty>Nenhum registro {d.itens.length ? "com esses filtros" : "neste período"}.</Empty>}
      {d && lista.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>{["Data e hora", "Pessoa", "Ação", "Caderno", "OS · amostra", "O que mudou / resultado", "Motivo / parecer"].map((h) => <th key={h} scope="col" className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {pag.itens.map((e) => (
                <tr key={e.id} className="border-t align-top">
                  <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{quando(e.em)}</td>
                  <th scope="row" className="px-3 py-2.5 text-left font-semibold">{e.porNome}</th>
                  <td className="px-3 py-2.5"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${COR[e.acao] || "bg-slate-100 text-slate-700"}`}>{ACOES[e.acao] || e.acao}</span></td>
                  <td className="px-3 py-2.5">{e.caderno || (e.matriz ? nomeMatriz(e.matriz) : "—")}</td>
                  <td className="whitespace-nowrap px-3 py-2.5">{e.os ? `${e.os} · ${e.amostra}` : e.amostra || "—"}</td>
                  <td className="px-3 py-2.5">{detalhe(e) || "—"}</td>
                  <td className="px-3 py-2.5 text-slate-600">{e.motivo || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Paginacao total={pag.total} pagina={pag.pagina} setPagina={pag.setPagina} porPagina={pag.porPagina} />
        </div>
      )}
      {d && <p className="text-xs text-slate-500">{lista.length} registro(s){lista.length !== d.itens.length ? ` de ${d.itens.length} no período` : ""}.</p>}
    </section>
  );
}
