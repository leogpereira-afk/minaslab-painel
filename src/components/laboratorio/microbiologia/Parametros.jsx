// Laboratório › Microbiologia › Parâmetros — cadastro de cada caderno pela Qualidade.
// Aqui ficam a tabela NMP, o tempo mínimo de incubação, a faixa contável, o limite do RLog,
// a unidade e o código do documento. Cada mudança cria uma VERSÃO em rascunho, que outra
// pessoa aprova; a versão vigente é a que o caderno usa ao lançar. Os demais só consultam.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Pencil, AlertTriangle, Upload } from "lucide-react";
import { Segmented, CarregandoModulo, ErroModulo, Modal, Aviso, Empty } from "../../ui.jsx";
import { Paginacao } from "../qualidade/comum.jsx";
import { usePagina } from "./paginas.js";
import { MATRIZES, nomeMatriz, camposDaVersao, combinacoesNmp, conferirVersao, variantesDa, varianteDe, memoriaCalculo } from "../../../../supabase/functions/_shared/mb-regras.mjs";
import { lerParametros, salvarVersao, aprovarVersao } from "../../../services/microbiologia.js";

const dataBr = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "—");
const txt = (v) => (v === null || v === undefined || v === "" ? "—" : typeof v === "number" ? String(v).replace(".", ",") : String(v));
const ROTULO = Object.fromEntries([
  ["unidade", "unidade"], ["lq", "LQ"], ["tempoMinHoras", "tempo mínimo de incubação"], ["limiteRlog", "limite do RLog"],
  ["fator", "fator do volume"], ["volumeFixo", "volume fixo"], ["maxColonias", "máximo de colônias"], ["volume", "volume inoculado"],
  ["faixaMin", "faixa mínima"], ["faixaMax", "faixa máxima"], ["nmpTubos", "tubos por série"], ["nmpVolumeBase", "diluição da tabela"],
  ["tabelaNmp", "tabela NMP"], ["sensibilidade", "sensibilidade do kit"], ["regraAtipicas", "regra das colônias atípicas"], ["documento", "código do documento"],
  ["varianteCalculo", "fórmula do cálculo"], ["justificativaCalculo", "justificativa da fórmula"],
]);

// Fórmula do cálculo: lista fechada de contas já programadas e testadas. Nunca texto livre —
// numa auditoria da 17025, expressão digitada à mão é método sem validação.
function BlocoCalculo({ p, f, setF }) {
  const lista = variantesDa(p);
  const v = varianteDe(p, f);
  if (!lista.length || !v) return null;
  const exemplo = memoriaCalculo(p, f, v.exemplo || {});
  return (
    <fieldset className="rounded-xl border border-slate-200 p-3">
      <legend className="px-1 text-xs font-bold uppercase tracking-wide text-slate-500">Cálculo</legend>
      <div className="space-y-3">
        <label className="block"><span className="label">Fórmula do cálculo</span>
          <select className="input h-10 py-1.5" value={f.varianteCalculo ?? v.id} onChange={(e) => setF((x) => ({ ...x, varianteCalculo: e.target.value }))}>
            {lista.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
          </select>
          <span className="mt-0.5 block text-[11px] text-slate-500">Trocar aqui muda o cálculo de todo lançamento novo. Os já aprovados ficam como estão.</span>
        </label>
        <div className="rounded-lg bg-slate-50 p-3 text-xs">
          <p className="font-mono text-[13px] text-slate-900">{v.formula}</p>
          <ul className="mt-1.5 space-y-0.5 text-slate-600">{(v.variaveis || []).map((t) => <li key={t}>• {t}</li>)}</ul>
          {exemplo && <p className="mt-2 text-slate-700"><span className="font-semibold">Exemplo:</span> <span className="font-mono">{exemplo}</span></p>}
          <p className="mt-1.5 text-[11px] text-slate-500">Origem: {v.origem}</p>
        </div>
        <label className="block"><span className="label">Por que esta fórmula</span>
          <textarea className="input min-h-[52px] py-2" value={f.justificativaCalculo ?? ""} onChange={(e) => setF((x) => ({ ...x, justificativaCalculo: e.target.value }))}
            placeholder="Ex.: conta do caderno de análise validado CDA-MB-003 Rev. 01." />
          <span className="mt-0.5 block text-[11px] text-slate-500">Fica no histórico da versão, para a auditoria.</span>
        </label>
      </div>
    </fieldset>
  );
}

// Tabela NMP: uma linha por combinação de tubos positivos. Dá para colar da planilha.
function TabelaNmp({ tubos, valor, onChange }) {
  const combos = useMemo(() => combinacoesNmp(tubos), [tubos]);
  const [colar, setColar] = useState("");
  const preenchidas = combos.filter((c) => valor?.[c]).length;
  const aplicarColagem = () => {
    const nova = { ...(valor || {}) };
    let lidas = 0;
    for (const linha of colar.split(/\r?\n/)) {
      const m = /^\s*(\d)\s*[-–\s]\s*(\d)\s*[-–\s]\s*(\d)\s*[\t;,|]+\s*(.+?)\s*$/.exec(linha);
      if (!m) continue;
      const chave = `${m[1]}-${m[2]}-${m[3]}`;
      if (combos.includes(chave)) { nova[chave] = m[4].trim(); lidas += 1; }
    }
    if (lidas) { onChange(nova); setColar(""); }
  };
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-600">{preenchidas} de {combos.length} combinações preenchidas. O caderno só aceita lançamento quando a combinação lida estiver aqui.</p>
      <details className="rounded-xl border bg-slate-50 p-2">
        <summary className="cursor-pointer text-xs font-semibold text-slate-700">Colar da planilha</summary>
        <p className="mt-1 text-[11px] text-slate-500">Uma linha por combinação, no formato <code>5-5-2 540</code> (separador: tabulação, ponto e vírgula ou vírgula).</p>
        <textarea className="input mt-1 min-h-[80px] py-1 font-mono text-xs" value={colar} onChange={(e) => setColar(e.target.value)} aria-label="Colar tabela NMP" />
        <button type="button" className="btn-outline mt-1 inline-flex h-8 items-center gap-1 text-xs" disabled={!colar.trim()} onClick={aplicarColagem}><Upload size={13} aria-hidden="true" />Aplicar</button>
      </details>
      <div className="max-h-72 overflow-auto rounded-xl border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-slate-50 text-left text-slate-500"><tr><th scope="col" className="px-2 py-1.5 font-semibold">Tubos positivos</th><th scope="col" className="px-2 py-1.5 font-semibold">Resultado</th></tr></thead>
          <tbody>
            {combos.map((c) => (
              <tr key={c} className="border-t">
                <th scope="row" className="px-2 py-1 text-left font-mono">{c}</th>
                <td className="px-2 py-1"><input className="input h-8 py-0.5 text-xs" value={valor?.[c] ?? ""} placeholder="—" aria-label={`Resultado para ${c}`}
                  onChange={(e) => onChange({ ...(valor || {}), [c]: e.target.value })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FormVersao({ item, aoFechar, aoGravado }) {
  const { parametro: p, vigente: v } = item;
  const campos = camposDaVersao(p);
  // Semeia a fórmula resolvida: sem isso, uma versão antiga sem o campo gravaria sem fórmula.
  const [f, setF] = useState(() => ({ ...v.config, ...(variantesDa(p).length && !v.config?.varianteCalculo ? { varianteCalculo: varianteDe(p, v.config).id } : {}) }));
  const [documento, setDocumento] = useState(v.documento || "");
  const [vigenciaDesde, setVigencia] = useState(new Date().toISOString().slice(0, 10));
  const [mudanca, setMudanca] = useState("");
  const [erro, setErro] = useState("");
  const [gravando, setGravando] = useState(false);
  const conf = conferirVersao(p, f, documento);
  const tabela = campos.find((c) => c.t === "tabelaNmp");
  const faltam = conf.aDefinir.map((k) => ROTULO[k] || k);
  const gravar = async () => {
    setGravando(true); setErro("");
    try { aoGravado(await salvarVersao({ parametro: p.id, config: f, documento, vigenciaDesde, mudanca })); }
    catch (e) { setErro(e.message); } finally { setGravando(false); }
  };
  return (
    <Modal titulo={`Nova versão · ${p.nome} · ${nomeMatriz(p.matriz)}`} aberto aoFechar={aoFechar} largura="max-w-3xl">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!conf.erros.length && mudanca.trim().length >= 10) gravar(); }}>
        <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Parte da versão {v.numero}, vigente desde {dataBr(v.vigenciaDesde)}. A versão nova fica em rascunho até outra pessoa da Qualidade aprovar; só então os cadernos passam a usá-la.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Código do documento</span>
            <input className="input h-10 py-1.5" value={documento} onChange={(e) => setDocumento(e.target.value)} placeholder="CDA-MB-001 Rev. 00" /></label>
          <label className="block"><span className="label">Vigente a partir de *</span>
            <input type="date" className="input h-10 py-1.5" value={vigenciaDesde} onChange={(e) => setVigencia(e.target.value)} /></label>
          {campos.filter((c) => c.t !== "tabelaNmp" && c.t !== "variante" && c.k !== "justificativaCalculo").map((c) => (
            <label key={c.k} className="block"><span className="label">{c.r}</span>
              {c.t === "opcao"
                ? <select className="input h-10 py-1.5" value={f[c.k] ?? ""} onChange={(e) => setF((x) => ({ ...x, [c.k]: e.target.value }))}><option value="">Escolha…</option>{c.op.map(([v2, t2]) => <option key={v2} value={v2}>{t2}</option>)}</select>
                : <input type={c.t === "numero" ? "number" : "text"} step="any" inputMode={c.t === "numero" ? "decimal" : undefined}
                  className="input h-10 py-1.5" value={f[c.k] ?? ""} onChange={(e) => setF((x) => ({ ...x, [c.k]: e.target.value }))} placeholder={c.dica ? "" : "—"} />}
              {c.dica && <span className="mt-0.5 block text-[11px] text-slate-500">{c.dica}</span>}
            </label>
          ))}
        </div>
        <BlocoCalculo p={p} f={f} setF={setF} />
        {tabela && (
          <fieldset className="rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-xs font-bold uppercase tracking-wide text-slate-500">{tabela.r}</legend>
            <TabelaNmp tubos={Number(f.nmpTubos) || 5} valor={f.tabelaNmp} onChange={(t) => setF((x) => ({ ...x, tabelaNmp: t }))} />
          </fieldset>
        )}
        <label className="block"><span className="label">O que mudou * (fica no histórico)</span>
          <textarea className="input min-h-[60px] py-2" value={mudanca} onChange={(e) => setMudanca(e.target.value)} placeholder="Ex.: tabela NMP de 3 tubos da ISO 4831 cadastrada; tempo mínimo conforme POP-LAB-063." /></label>
        {!!faltam.length && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Continua a definir: {faltam.join(", ")}. O caderno avisa isso no topo.</p>}
        {!!conf.erros.length && <ul className="space-y-1 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{conf.erros.map((x) => <li key={x}>• {x}</li>)}</ul>}
        {erro && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{erro}</div>}
        <div className="flex justify-end gap-2 border-t pt-3">
          <button type="button" className="btn-outline" onClick={aoFechar}>Cancelar</button>
          <button type="submit" className="btn-primary" disabled={gravando || !!conf.erros.length || mudanca.trim().length < 10}>{gravando ? "Gravando…" : "Gravar rascunho"}</button>
        </div>
      </form>
    </Modal>
  );
}

function Detalhe({ item, sou, usuario, aoFechar, aoEditar, aoAprovado, aoErro }) {
  const { parametro: p, vigente: v, rascunho, versoes, lancamentos } = item;
  const [gravando, setGravando] = useState(false);
  const campos = camposDaVersao(p);
  const aprovar = async () => {
    setGravando(true);
    try { aoAprovado(await aprovarVersao(p.id, rascunho.id)); } catch (e) { aoErro(e.message); } finally { setGravando(false); }
  };
  const valor = (c, cfg) => (c.t === "tabelaNmp" ? `${Object.keys(cfg[c.k] || {}).length} de ${combinacoesNmp(Number(cfg.nmpTubos) || 5).length} combinações`
    : c.t === "opcao" ? ((c.op.find(([x]) => x === cfg[c.k]) || [])[1] ?? "—")
      : c.t === "variante" ? (variantesDa(p).find((x) => x.id === cfg[c.k])?.nome ?? "—") : txt(cfg[c.k]));
  return (
    <Modal titulo={`${p.nome} · ${nomeMatriz(p.matriz)}`} aberto aoFechar={aoFechar} largura="max-w-3xl">
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">Versão {v.numero} desde {dataBr(v.vigenciaDesde)}</span>
          {v.documento && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">{v.documento}</span>}
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">{lancamentos} lançamento(s)</span>
        </div>
        <dl className="grid grid-cols-[minmax(160px,240px)_1fr] gap-x-3 gap-y-1">
          {campos.map((c) => (
            <div key={c.k} className="contents"><dt className="text-slate-500">{c.r}</dt><dd>{valor(c, v.config)}</dd></div>
          ))}
        </dl>
        {!!(v.aDefinir || []).length && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <AlertTriangle size={13} className="mr-1 inline" aria-hidden="true" />A definir pela Qualidade: <b>{v.aDefinir.map((k) => ROTULO[k] || k).join(", ")}</b>.
          </p>
        )}
        {rascunho && (
          <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-xs">
            <b className="text-slate-800">Versão {rascunho.numero} em rascunho</b> · vigente a partir de {dataBr(rascunho.vigenciaDesde)} · criada por {rascunho.autor}
            {rascunho.mudanca && <p className="mt-1 text-slate-600">“{rascunho.mudanca}”</p>}
            {sou.qualidade && (rascunho.autor !== usuario || sou.direcao)
              ? <button type="button" className="btn-primary mt-2 inline-flex items-center gap-1.5" disabled={gravando} onClick={aprovar}><Check size={14} aria-hidden="true" />{gravando ? "Aprovando…" : "Aprovar esta versão"}</button>
              : <p className="mt-1 text-slate-500">A aprovação é feita por outra pessoa da Qualidade.</p>}
          </div>
        )}
        {versoes.length > 1 && (
          <details className="rounded-xl border p-3">
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">Histórico das versões ({versoes.length})</summary>
            <ul className="mt-2 space-y-1 text-xs text-slate-600">
              {[...versoes].reverse().map((x) => (
                <li key={x.id}>v{x.numero} · {dataBr(x.vigenciaDesde)} · {x.status === "RASCUNHO" ? "rascunho" : x.status === "VIGENTE" ? "aprovada" : String(x.status).toLowerCase()}{x.mudanca ? ` · ${x.mudanca}` : ""}</li>
              ))}
            </ul>
          </details>
        )}
        <div className="flex justify-end gap-2 border-t pt-3">
          {sou.qualidade && !rascunho && <button type="button" className="btn-outline inline-flex items-center gap-1.5" onClick={() => aoEditar(item)}><Pencil size={14} aria-hidden="true" />Nova versão</button>}
        </div>
      </div>
    </Modal>
  );
}

export default function Parametros() {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [matriz, setMatriz] = useState("AGUA");
  const [so, setSo] = useState("");
  const [aberto, setAberto] = useState(null);
  const [form, setForm] = useState(null);
  const [aviso, setAviso] = useState(null);
  const carregar = useCallback(() => { setErro(""); lerParametros().then(setD).catch((e) => setErro(e.message)); }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const itens = useMemo(() => (d?.itens || []).filter((i) => i.parametro.matriz === matriz
    && (!so || (so === "definir" ? (i.vigente.aDefinir || []).length : i.rascunho))), [d, matriz, so]);
  const pag = usePagina(itens);
  if (erro) return <ErroModulo mensagem={erro} aoTentar={carregar} />;
  if (!d) return <CarregandoModulo />;
  const aDefinir = (d.itens || []).filter((i) => (i.vigente.aDefinir || []).length).length;
  const rascunhos = (d.itens || []).filter((i) => i.rascunho).length;
  const atualizar = (item) => { setAberto(null); setForm(null); carregar(); setAviso({ tipo: "ok", texto: item }); };

  return (
    <section className="space-y-3">
      <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
      <p className="text-sm text-slate-600">O que cada caderno usa ao lançar: tabela NMP, tempo mínimo de incubação, faixa contável, limite do RLog, unidade e documento. Cada mudança vira uma versão, aprovada por outra pessoa da Qualidade; os lançamentos antigos continuam com a versão que valia na época.</p>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <Segmented opcoes={MATRIZES.map((m) => ({ valor: m.id, rotulo: `${m.nome} · ${(d.itens || []).filter((i) => i.parametro.matriz === m.id).length}` }))} valor={matriz} onChange={setMatriz} />
        <div className="flex flex-wrap gap-2 text-sm">
          {[["", `${(d.itens || []).length} parâmetro(s)`, "bg-white"], ["definir", `${aDefinir} com item a definir`, "bg-amber-50 text-amber-900"], ["rascunho", `${rascunhos} em rascunho`, "bg-teal-50 text-teal-900"]].map(([k, t, c]) => (
            <button key={k || "todos"} type="button" aria-pressed={so === k} onClick={() => setSo(k)} className={`rounded-xl border px-3 py-1.5 ${c} ${so === k ? "ring-2 ring-brand" : ""}`}>{t}</button>
          ))}
        </div>
      </div>
      {!d.sou.qualidade && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Você consulta o cadastro. Quem altera é a Qualidade (ou a direção).</p>}

      {!itens.length ? <Empty>Nenhum parâmetro com esse filtro.</Empty> : (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr>{["Parâmetro", "Versão", "Documento", "Incubação", "Limite RLog", "A definir", "Lançamentos"].map((h) => <th key={h} scope="col" className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {pag.itens.map((i) => (
                <tr key={i.parametro.id} className="cursor-pointer border-t hover:bg-slate-50" onClick={() => setAberto(i)}>
                  <th scope="row" className="px-3 py-2.5 text-left font-semibold"><button type="button" className="hover:underline" onClick={(e) => { e.stopPropagation(); setAberto(i); }}>{i.parametro.nome}</button></th>
                  <td className="px-3 py-2.5">v{i.vigente.numero}{i.rascunho ? <span className="ml-1 rounded-full bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-900">rascunho</span> : null}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-500">{i.vigente.documento || "—"}</td>
                  <td className="px-3 py-2.5">{i.vigente.config.tempoMinHoras != null ? `≥ ${i.vigente.config.tempoMinHoras} h` : "—"}</td>
                  <td className="px-3 py-2.5">{txt(i.vigente.config.limiteRlog)}</td>
                  <td className="px-3 py-2.5 text-xs">{(i.vigente.aDefinir || []).length ? <span className="text-amber-800">{i.vigente.aDefinir.map((k) => ROTULO[k] || k).join(", ")}</span> : <span className="text-emerald-700">completo</span>}</td>
                  <td className="px-3 py-2.5">{i.lancamentos}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Paginacao total={pag.total} pagina={pag.pagina} setPagina={pag.setPagina} porPagina={pag.porPagina} />
        </div>
      )}

      {aberto && !form && (
        <Detalhe item={aberto} sou={d.sou} usuario={d.usuario} aoFechar={() => setAberto(null)} aoEditar={(i) => setForm(i)}
          aoErro={(texto) => setAviso({ tipo: "erro", texto })} aoAprovado={() => atualizar("Versão aprovada: os cadernos já usam a configuração nova.")} />
      )}
      {form && <FormVersao item={form} aoFechar={() => setForm(null)} aoGravado={() => atualizar("Rascunho gravado. Outra pessoa da Qualidade precisa aprovar para valer nos cadernos.")} />}
    </section>
  );
}
