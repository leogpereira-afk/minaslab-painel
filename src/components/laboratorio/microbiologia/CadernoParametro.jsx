// Caderno de um parâmetro no ano: cabeçalho (documento, versão, valores a definir),
// filtros e a tabela de lançamentos. "+ Lançar resultado" abre o formulário.

import { Paginacao } from "../qualidade/comum.jsx";
import { usePagina } from "./paginas.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Plus, AlertTriangle, Download } from "lucide-react";
import { CarregandoModulo, ErroModulo, Aviso } from "../../ui.jsx";
import { dataHora } from "../../../lib/laboratorioEntradas.js";
import { STATUS, FAMILIAS } from "../../../../supabase/functions/_shared/mb-regras.mjs";
import { lerCaderno } from "../../../services/microbiologia.js";
import { getSessao } from "../../../lib/sessao.js";
import { baixarPlanilha } from "../../../lib/planilha.js";
import { textoLeituras, textoProvas } from "./rotulos.js";
import FormLancamento from "./FormLancamento.jsx";
import DetalheLancamento from "./DetalheLancamento.jsx";

const A_DEFINIR = {
  tempoMinHoras: "tempo mínimo de incubação", documento: "código do documento", unidade: "unidade", faixaMin: "faixa contável (mínimo)",
  faixaMax: "faixa contável (máximo)", tabelaNmp: "tabela NMP", regraEndotoxina: "regra do resultado da endotoxina", limiteRlog: "limite do RLog (confirmar)", regraAtipicas: "regra das colônias atípicas (ISO 9308-1, confirmar)",
};

export default function CadernoParametro({ parametro, ano, amostras, prefill, voltar, aoMudar }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [status, setStatus] = useState("");
  const [form, setForm] = useState(prefill ? { modo: "lancar", inicial: prefill } : null);
  const [aberto, setAberto] = useState(null);
  const [aviso, setAviso] = useState(null);
  const usuario = getSessao()?.usuario || getSessao()?.sub || "";
  const carregar = useCallback(() => { setErro(""); lerCaderno(parametro, ano).then(setD).catch((e) => setErro(e.message)); }, [parametro, ano]);
  useEffect(() => { carregar(); }, [carregar]);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (d?.lancamentos || []).filter((l) => (!status || l.status === status || (status === "ALERTA" && l.temAlerta))
      && (!t || (String(l.numero ?? "") === t.replace(/^#/, "") || [l.os, l.amostra, l.codigoAmostra, l.analistaNome].join(" ").toLowerCase().includes(t))));
  }, [d, busca, status]);
  const pag = usePagina(lista);

  if (erro) return <ErroModulo mensagem={erro} aoTentar={carregar} />;
  if (!d) return <CarregandoModulo />;
  const p = d.parametro, cfg = d.versao?.config || {};
  const podeLancar = !d.somenteLeitura && (d.sou.analista || d.sou.aprovador);
  // Exporta o caderno no formato do formulário: cabeçalho com documento, versão e emissão.
  const baixar = () => {
    const hoje = new Date().toLocaleDateString("pt-BR");
    const col = [["id", "ID"], ["os", "OS"], ["amostra", "Amostra"], ["incubacao", "Incubação"], ["leitura", "Leitura"], ["leituras", "Leituras"], ["resultado", "Resultado"],
      ["unidade", "Unidade"], ["calculo", "Cálculo"], ["provas", "Confirmação"], ["branco", "Branco"], ["cp", "Controle +"], ["cn", "Controle −"], ["cepas", "Cepas"], ["lote", "Lote do meio"],
      ["vidrarias", "Vidrarias"], ["equip", "Equipamentos"], ["duplicata", "Duplicata"], ["obs", "Observação"], ["just", "Justificativa"], ["analista", "Analista"],
      ["status", "Status"], ["aprovacao", "Aprovação"]];
    baixarPlanilha({
      nome: `caderno-${p.id}-${ano}`,
      titulo: `MinasLab · ${d.titulo} · ${d.versao?.documento || "documento a definir"} · versão ${d.versao?.numero ?? "—"} · emitido em ${hoje}`,
      colunas: col.map(([chave, rotulo]) => ({ chave, rotulo, tipo: "texto" })),
      linhas: [...lista].sort((a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0)).map((l) => ({
        id: l.numero != null ? String(l.numero) : "", os: l.os, amostra: l.amostra, incubacao: l.incubadoEm ? dataHora(l.incubadoEm) : "", leitura: dataHora(l.lidoEm),
        leituras: p.resultados ? p.resultados.map((x, i) => `${x.rotulo}: ${textoLeituras(i === 0 ? l.leituras : l.leiturasExtras?.[x.id])}`).join(" · ") : textoLeituras(l.leituras),
        resultado: l.resultado?.texto || "", unidade: cfg.unidade || "", calculo: l.memoria ?? "", provas: l.provas && Object.keys(l.provas).length ? textoProvas(l.provas, p) : "",
        branco: l.branco === "A" ? "A" : l.branco === "P" ? "P" : "", cp: l.controlePositivo || "", cn: l.controleNegativo || "", cepas: l.cepas || "", lote: l.lotes || "",
        vidrarias: l.vidrarias || "", equip: (l.equipamentos || []).join(", "), duplicata: l.verificacao?.parecer || "", obs: l.observacao || "", just: l.justificativa || "",
        analista: l.analistaNome || l.analista || "", status: STATUS[l.status]?.rotulo || l.status,
        aprovacao: l.aprovadoPor ? `${l.aprovadoPorNome || l.aprovadoPor} · ${new Date(l.aprovadoEm).toLocaleString("pt-BR")}` : "",
      })),
    });
  };
  const gravado = (texto) => { setForm(null); setAberto(null); setAviso({ tipo: "ok", texto }); carregar(); aoMudar?.(); };

  return (
    <div className="space-y-4">
      <button type="button" className="btn-ghost inline-flex items-center gap-1 text-sm" onClick={voltar}><ArrowLeft size={15} aria-hidden="true" />Cadernos {ano}</button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h2 className="font-display text-2xl font-bold text-slate-900">{d.titulo}</h2>
          <div className="flex flex-wrap gap-1.5 text-xs">
            <span className={`rounded-md px-2 py-1 font-semibold ${d.somenteLeitura ? "bg-slate-200 text-slate-700" : "bg-teal-50 text-teal-800"}`}>{d.somenteLeitura ? "Caderno encerrado (só leitura)" : "Caderno aberto"}</span>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700">{FAMILIAS[p.familia]}</span>
            {d.versao?.documento && <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700">{d.versao.documento}</span>}
            <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700">Versão {d.versao?.numero} · vigente desde {String(d.versao?.vigenciaDesde || "").split("-").reverse().join("/")}</span>
            {cfg.unidade && <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700">{cfg.unidade}</span>}
            {cfg.limiteRlog != null && <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700" title="Critério de precisão da duplicata (FM-LAB-028 2026)">RLog ≤ {String(cfg.limiteRlog).replace(".", ",")}</span>}
            {cfg.tempoMinHoras != null && <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700" title="Tempo mínimo entre incubação e leitura (POP)">Incubação ≥ {cfg.tempoMinHoras} h</span>}
            <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-700">{d.lancamentos.length} lançamento(s)</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-outline inline-flex items-center gap-1.5" disabled={!lista.length} onClick={baixar}><Download size={15} aria-hidden="true" />Baixar caderno</button>
          {podeLancar && <button type="button" className="btn-primary inline-flex items-center gap-1.5" onClick={() => setForm({ modo: "lancar", inicial: null })}><Plus size={15} aria-hidden="true" />Lançar resultado</button>}
        </div>
      </div>
      {!!d.versao?.aDefinir?.length && (
        <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
          <span>Valores ainda a definir pela Qualidade neste parâmetro: <b>{d.versao.aDefinir.map((k) => A_DEFINIR[k] || k).join(", ")}</b>. Esses itens não estão nos POPs da pasta da Microbiologia{p.familia === "NMP" && !cfg.tabelaNmp ? " — e o NMP só lança depois que a tabela for cadastrada" : ""}.</span>
        </div>
      )}
      {!d.sou.analista && !d.sou.aprovador && !d.somenteLeitura && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Você consulta este caderno. Para lançar, a direção precisa marcar você como analista (Microbiologia › Papéis).</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="block"><span className="label">Buscar ID, OS, amostra ou analista</span><input className="input h-10 w-64 py-1.5" value={busca} onChange={(e) => setBusca(e.target.value)} /></label>
        <label className="block"><span className="label">Status</span>
          <select className="input h-10 py-1.5" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Todos</option><option value="AGUARDANDO_APROVACAO">Aguardando aprovação</option><option value="APROVADO">Aprovado</option><option value="ALERTA">Com alerta</option>
          </select></label>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>{["ID", "OS · amostra", "Incubação", "Leitura", "Resultado", "Branco", "Controles", "Duplicata", "Analista", "Status"].map((h) => <th key={h} scope="col" className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {pag.itens.map((l) => {
              const st = STATUS[l.status] || { rotulo: l.status, classe: "" };
              return (
                <tr key={l.id} className="cursor-pointer border-t hover:bg-slate-50" onClick={() => setAberto(l)}>
                  <td className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-600 tabular-nums">{l.numero ?? "—"}</td>
                  <th scope="row" className="px-3 py-2.5 text-left font-semibold"><button type="button" className="text-left hover:underline" onClick={(e) => { e.stopPropagation(); setAberto(l); }}>{l.os} · {l.amostra}</button></th>
                  <td className="px-3 py-2.5">{l.incubadoEm ? dataHora(l.incubadoEm) : "—"}</td>
                  <td className="px-3 py-2.5">{dataHora(l.lidoEm)}</td>
                  <td className="px-3 py-2.5 font-semibold">{l.resultado?.texto}</td>
                  <td className="px-3 py-2.5">{l.branco === "P" ? <span className="font-bold text-red-700">com crescimento</span> : l.branco ? "ok" : "—"}</td>
                  <td className="px-3 py-2.5">{p.controles === false ? "n/a" : l.controlePositivo ? (l.controlePositivo === "POSITIVO" && l.controleNegativo === "NEGATIVO" ? "C+ ✓ C− ✓" : <span className="font-bold text-red-700">fora</span>) : "—"}</td>
                  <td className="px-3 py-2.5">{l.verificacao ? <span className={l.verificacao.parecer === "INACEITÁVEL" ? "font-bold text-red-700" : l.verificacao.alerta ? "text-amber-700" : ""}>{l.verificacao.parecer.toLowerCase()}</span> : "—"}</td>
                  <td className="px-3 py-2.5">{l.analistaNome || l.analista}</td>
                  <td className="px-3 py-2.5"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${st.classe}`}>{st.rotulo}</span>{l.temAlerta && <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">alerta</span>}</td>
                </tr>
              );
            })}
            {!lista.length && <tr><td colSpan="10" className="p-6 text-center text-slate-500">{d.lancamentos.length ? "Nenhum lançamento com esse filtro." : "Nenhum lançamento neste caderno ainda."}</td></tr>}
          </tbody>
        </table>
          <Paginacao total={pag.total} pagina={pag.pagina} setPagina={pag.setPagina} porPagina={pag.porPagina} />
      </div>
      <p className="text-xs text-slate-500">Analista e data/hora são gravados pelo login. O histórico de lançamentos e alterações fica na aba Rastreabilidade.</p>

      {form && (
        <FormLancamento parametro={p} versao={d.versao} ano={ano} amostras={amostras} equipamentos={d.equipamentos} sugestoes={d.sugestoes} lotesCqa={d.lotesCqa}
          inicial={form.inicial} modo={form.modo} aoFechar={() => setForm(null)}
          aoGravado={(l) => gravado(form.modo === "lancar" ? `ID ${l.numero} · resultado da amostra ${l.amostra} lançado: ${l.resultado.texto}. Aguardando aprovação.` : `Lançamento da amostra ${l.amostra} corrigido. Volta para aprovação.`)} />
      )}
      {aberto && !form && (
        <DetalheLancamento lancamento={aberto} parametro={p} unidade={cfg.unidade} sou={d.sou} usuario={usuario} somenteLeitura={d.somenteLeitura}
          aoFechar={() => setAberto(null)} aoCorrigir={(l) => setForm({ modo: "corrigir", inicial: l })}
          aoAtualizado={(l) => gravado(`Lançamento da amostra ${l.amostra} aprovado${l.ncCodigo ? ` · aberta a ${l.ncCodigo}` : ""}.`)} />
      )}
      <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
    </div>
  );
}
