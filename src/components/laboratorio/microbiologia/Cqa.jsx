// Laboratório › Microbiologia › CQA — Controle de Qualidade Analítica.
// Substitui a pasta CQA - MICROBIOLOGIA (um arquivo por lote) e a FM-LAB-077:
//   Validade: todos os lotes com a régua da FM-LAB-077 (apto ≥ 10 dias, para vencer, vencido).
//   Um cadastro por formulário (CQA-LAB-001, 005, 006, 007, 008, 009, 040, 068).
// Quem registra fica gravado pelo login; outra pessoa (aprovador ou Qualidade) confere.
// Os lotes de meio conferidos alimentam o "Lote do meio" dos cadernos.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Download, CheckCircle2, Pencil, X, Search, Upload } from "lucide-react";
import { Segmented, CarregandoModulo, ErroModulo, Modal, Aviso, Empty } from "../../ui.jsx";
import { baixarPlanilha } from "../../../lib/planilha.js";
import {
  TIPOS, FORMULARIOS, camposDo, tipoPorId, meioPorId, situacaoValidade, SITUACAO, aprovado, resumoCqa, GRADE_LAL,
} from "../../../../supabase/functions/_shared/cqa-regras.mjs";
import { lerCqa, conferirRegistroCqa, lerUsoCqa, buscarAmostraCqa, importarCqa } from "../../../services/microbiologia.js";
import FormCqa, { ChipValidade } from "./FormCqa.jsx";

const dataBr = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "—");
const dataHoraBr = (d) => (d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
const ROTULO_COND = { APROVADO: "Aprovado", REPROVADO: "Reprovado", LIBERADO: "Liberado", NAO_LIBERADO: "Não liberado", FORA_DE_USO: "Fora de uso" };

// Valor de um campo como texto (detalhe e planilha).
function valorCampo(c, r) {
  const v = r[c.k];
  if (v === undefined || v === null || v === "") return "—";
  switch (c.t) {
    case "opcao": return (c.op.find(([x]) => x === v) || [null, v])[1];
    case "meio": return meioPorId(v)?.nome || v;
    case "data": return dataBr(v);
    case "datahora": return dataHoraBr(v);
    case "cepaCqa": return r.cepaNome || v;
    case "estoque": return "";
    case "reagentes": return (v || []).map((x) => `${x.produto} (lote ${x.lote || "—"}, ${x.fornecedor || "—"}, val. ${dataBr(x.validade)}${x.quantidade ? `, ${x.quantidade}` : ""})`).join("; ") || "—";
    case "itens": return (v || []).map((x) => `${x.quantidade || ""} ${x.material}`.trim()).join("; ") || "—";
    case "grade": return GRADE_LAL.map(([k]) => `${k}: ${(v[k] || []).map((x) => (x === "P" ? "+" : x === "N" ? "−" : "?")).join(" ")}`).join(" · ");
    default: return String(v).replace(/^(\d+)\.(\d+)$/, "$1,$2");
  }
}

// Amostras analisadas com o lote (importadas das planilhas de 2026 + lançamentos do sistema).
function AmostrasDoLote({ id }) {
  const [itens, setItens] = useState(null);
  const [erro, setErro] = useState("");
  const [todos, setTodos] = useState(false);
  useEffect(() => { lerUsoCqa(id).then(setItens).catch((e) => setErro(e.message)); }, [id]);
  if (erro) return <p className="text-xs text-red-700">{erro}</p>;
  if (!itens) return <p className="text-xs text-slate-500">Carregando amostras…</p>;
  if (!itens.length) return <p className="text-xs text-slate-500">Nenhuma amostra registrada com este lote.</p>;
  const lista = todos ? itens : itens.slice(0, 30);
  return (
    <div className="space-y-1">
      <div className="max-h-72 overflow-auto rounded-xl border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-slate-50 text-left text-slate-500"><tr>{["Amostra", "Caderno", "Data", "Origem"].map((h) => <th key={h} scope="col" className="px-2 py-1.5 font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {lista.map((u, i) => (
              <tr key={`${u.amostra}-${u.caderno}-${i}`} className="border-t">
                <td className="px-2 py-1.5 font-semibold">{u.amostra}{u.numero != null ? <span className="ml-1 font-normal text-slate-400">ID {u.numero}</span> : null}</td>
                <td className="px-2 py-1.5">{u.caderno}</td>
                <td className="px-2 py-1.5">{dataBr(u.data)}</td>
                <td className="px-2 py-1.5 text-slate-500">{u.origem === "sistema" ? "lançamento" : "planilha 2026"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {itens.length > 30 && <button type="button" className="text-xs font-semibold text-teal-800 hover:underline" onClick={() => setTodos((x) => !x)}>{todos ? "Mostrar menos" : `Mostrar as ${itens.length} amostras`}</button>}
    </div>
  );
}

function Detalhe({ r, sou, usuario, hoje, aoFechar, aoEditar, aoConferido }) {
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState("");
  const t = tipoPorId(r.tipo);
  const proprio = r.preparadoPor === usuario || r.alteradoPor === usuario;
  const podeConferir = r.situacao !== "CONFERIDO" && (sou.aprovador || sou.qualidade) && (!proprio || sou.direcao);
  const podeEditar = r.situacao === "CONFERIDO" ? sou.aprovador || sou.qualidade : r.preparadoPor === usuario || sou.aprovador || sou.qualidade;
  const st = SITUACAO[r.situacao] || SITUACAO.AGUARDANDO;
  const conferir = async () => {
    setGravando(true); setErro("");
    try { aoConferido(await conferirRegistroCqa(r.id)); } catch (e) { setErro(e.message); } finally { setGravando(false); }
  };
  return (
    <Modal titulo={`${resumoCqa(r) || t.nome} · ${t.formulario}`} aberto aoFechar={aoFechar} largura="max-w-3xl">
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.classe}`}>{st.rotulo}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${aprovado(r) ? "bg-emerald-50 text-emerald-800" : "bg-red-100 text-red-800"}`}>{ROTULO_COND[r.condicao] || "—"}</span>
          {r.validade && <ChipValidade validade={r.validade} hoje={hoje} />}
        </div>
        {FORMULARIOS[r.tipo].map((s) => (
          <section key={s.titulo}>
            <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">{s.titulo}</h3>
            <dl className="grid grid-cols-[minmax(140px,220px)_1fr] gap-x-3 gap-y-1">
              {s.campos.filter((c) => c.t !== "estoque").map((c) => <FragmentoCampo key={c.k} c={c} r={r} />)}
            </dl>
          </section>
        ))}
        <section>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Amostras analisadas com este lote</h3>
          <AmostrasDoLote id={r.id} />
        </section>
        {!!r.pendencias?.length && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <b>Pendências encontradas na importação da planilha</b>
            <ul className="mt-1 space-y-0.5">{r.pendencias.map((x) => <li key={x}>• {x}</li>)}</ul>
          </div>
        )}
        <dl className="grid grid-cols-[minmax(140px,220px)_1fr] gap-x-3 gap-y-1 border-t pt-2 text-xs">
          {r.origem === "IMPORTADO_PLANILHA" && <><dt className="text-slate-500">Importado de</dt><dd>{r.arquivo} · aba {r.aba}{r.loteOriginal && r.loteOriginal !== r.loteInterno ? ` · lote na planilha: ${r.loteOriginal}` : ""}</dd></>}
          <dt className="text-slate-500">Registrado por</dt><dd>{r.preparadoPorNome || r.preparadoPor} · {dataHoraBr(r.criadoEm)}</dd>
          {r.alteradoPor && <><dt className="text-slate-500">Última alteração</dt><dd>{r.alteradoPor} · {dataHoraBr(r.alteradoEm)}{r.revisoes?.at(-1)?.motivo ? ` · “${r.revisoes.at(-1).motivo}”` : ""}</dd></>}
          {r.conferidoPor && <><dt className="text-slate-500">Conferido por</dt><dd>{r.conferidoPorNome || r.conferidoPor} · {dataHoraBr(r.conferidoEm)}</dd></>}
        </dl>
        {erro && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{erro}</div>}
        {r.situacao !== "CONFERIDO" && proprio && !sou.direcao && <p className="text-xs text-slate-500">A conferência é feita por outra pessoa (aprovador ou Qualidade).</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
          {podeEditar && <button type="button" className="btn-outline inline-flex items-center gap-1.5" onClick={() => aoEditar(r)}><Pencil size={14} aria-hidden="true" />Alterar</button>}
          {podeConferir && <button type="button" className="btn-primary inline-flex items-center gap-1.5" disabled={gravando} onClick={conferir}><CheckCircle2 size={15} aria-hidden="true" />{gravando ? "Conferindo…" : "Conferir"}</button>}
        </div>
      </div>
    </Modal>
  );
}
const FragmentoCampo = ({ c, r }) => (<><dt className="text-slate-500">{c.r}</dt><dd className="break-words">{valorCampo(c, r)}</dd></>);

// Colunas resumidas da lista de cada tipo.
function colunas(tipo) {
  const base = [["lote", "Lote"], ["item", tipo === "MEIO" ? "Meio / solução" : tipo === "CEPA" ? "Cepa" : tipo === "MATERIAL" ? "Material" : tipo === "CULTURA" ? "Cepa" : "Registro"], ["data", "Data"], ["validade", "Validade"], ["condicao", "Condição"], ["situacao", "Conferência"], ["por", "Registrado por"]];
  return base;
}
const itemDe = (r) => (r.tipo === "MEIO" ? meioPorId(r.meio)?.nome : r.tipo === "CEPA" ? `${r.especie || ""} ${r.atcc ? `(${r.atcc})` : ""}` : r.tipo === "MATERIAL" ? r.material : r.tipo === "CULTURA" ? r.cepaNome : r.tipo === "ESTERILIZACAO" ? (r.itens || []).map((x) => x.material).join(", ") : r.tipo === "DESPIRO" ? `${r.quantidade || "?"} vidrarias` : r.tipo === "KIT_LAL" ? `λ ${String(r.sensibilidade || "").replace(".", ",")} EU/mL` : "Água purificada") || "—";
const loteDe = (r) => r.loteInterno || r.loteCepa || r.loteFornecedor || r.loteKit || "—";
const dataDe = (r) => r.preparadoEm || String(r.trabalhoLeitura || r.leituraEm || r.incubacaoEm || r.criadoEm || "").slice(0, 10);

export default function Cqa() {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState("validade");
  const [filtro, setFiltro] = useState("atencao");
  const [busca, setBusca] = useState("");
  const [form, setForm] = useState(null); // { tipo, inicial }
  const [aberto, setAberto] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [porAmostra, setPorAmostra] = useState(null); // { amostra, ids } | { carregando }
  const [importando, setImportando] = useState("");
  const importar = async (file) => {
    if (!file) return;
    setImportando("Lendo o arquivo…");
    try {
      const dados = JSON.parse(await file.text());
      const r = await importarCqa(dados, (f, t) => setImportando(`Importando… parte ${f} de ${t}`));
      setAviso({ tipo: "ok", texto: `Importação concluída: ${r.registros} registros do CQA e o vínculo de ${r.usos} lotes com as amostras. Registros que já existiam não foram alterados.` });
      carregar();
    } catch (e) { setAviso({ tipo: "erro", texto: e.message || "Não foi possível ler o arquivo." }); } finally { setImportando(""); }
  };
  const pareceAmostra = /\d+\s*\/\s*\d{4}/.test(busca);
  const buscarAmostra = async () => {
    setPorAmostra({ carregando: true });
    try { setPorAmostra(await buscarAmostraCqa(busca)); } catch (e) { setPorAmostra(null); setAviso({ tipo: "erro", texto: e.message }); }
  };
  const carregar = useCallback(() => { setErro(""); lerCqa().then(setD).catch((e) => setErro(e.message)); }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const registros = useMemo(() => d?.registros || [], [d]);
  const hoje = d?.hoje || new Date().toISOString().slice(0, 10);
  const doTipo = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return registros.filter((r) => r.tipo === aba && (!t || [loteDe(r), itemDe(r), r.preparadoPorNome].join(" ").toLowerCase().includes(t)));
  }, [registros, aba, busca]);
  const comValidade = useMemo(() => registros
    .filter((r) => r.validade && aprovado(r))
    .map((r) => ({ r, s: situacaoValidade(r.validade, hoje) }))
    .filter(({ s }) => filtro === "todos" || (filtro === "atencao" ? s.chave !== "apto" : s.chave === filtro))
    .filter(({ r }) => !busca.trim() || [loteDe(r), itemDe(r)].join(" ").toLowerCase().includes(busca.trim().toLowerCase()))
    .sort((a, b) => (a.s.dias ?? 9e9) - (b.s.dias ?? 9e9)), [registros, hoje, filtro, busca]);

  if (erro) return <ErroModulo mensagem={erro} aoTentar={carregar} />;
  if (!d) return <CarregandoModulo />;
  const pode = d.sou.analista || d.sou.aprovador || d.sou.qualidade;
  const aguardando = registros.filter((r) => r.situacao !== "CONFERIDO").length;
  const gravado = (r, texto) => { setForm(null); setAberto(null); setAviso({ tipo: "ok", texto }); setD((x) => ({ ...x, registros: [r, ...x.registros.filter((y) => y.id !== r.id)] })); };

  const baixar = () => {
    const t = tipoPorId(aba);
    const campos = camposDo(aba).filter((c) => c.t !== "estoque");
    baixarPlanilha({
      nome: `cqa-${t.formulario.toLowerCase()}-${hoje.slice(0, 4)}`,
      titulo: `MinasLab · ${t.nome} · ${t.formulario} · emitido em ${dataBr(hoje)}`,
      colunas: [...campos.map((c) => ({ chave: c.k, rotulo: c.r, tipo: "texto" })), { chave: "_sit", rotulo: "Conferência", tipo: "texto" }, { chave: "_por", rotulo: "Registrado por", tipo: "texto" }, { chave: "_conf", rotulo: "Conferido por", tipo: "texto" }],
      linhas: doTipo.map((r) => ({ ...Object.fromEntries(campos.map((c) => [c.k, valorCampo(c, r)])), _sit: (SITUACAO[r.situacao] || SITUACAO.AGUARDANDO).rotulo, _por: r.preparadoPorNome || r.preparadoPor, _conf: r.conferidoPorNome || "" })),
    });
  };

  return (
    <section className="space-y-3">
      <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
      <p className="text-sm text-slate-600">Controle de Qualidade Analítica: preparo e liberação dos lotes de meios, água, cepas, culturas e materiais. Os reagentes, cepas, kits e materiais vêm do Estoque. Os lotes de meio conferidos aparecem no “Lote do meio” dos cadernos.</p>
      <div className="overflow-x-auto">
        <Segmented opcoes={[{ valor: "validade", rotulo: "Validade" }, ...TIPOS.map((t) => ({ valor: t.id, rotulo: `${t.curto} · ${registros.filter((r) => r.tipo === t.id).length}` }))]} valor={aba} onChange={(v) => { setAba(v); setBusca(""); }} />
      </div>
      {!!aguardando && <p className="text-xs text-amber-800">{aguardando} registro(s) aguardando conferência.</p>}
      {d.sou.direcao && !registros.some((r) => r.origem === "IMPORTADO_PLANILHA") && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-600">
          <span className="flex-1">Direção: importe os lotes de 2026 da pasta CQA - MICROBIOLOGIA com o arquivo <b>importacao-cqa-2026.json</b>, já com o vínculo às amostras dos cadernos.</span>
          {importando ? <span className="font-semibold text-teal-800">{importando}</span> : (
            <label className="btn-outline inline-flex h-9 cursor-pointer items-center gap-1.5"><Upload size={14} aria-hidden="true" />Importar planilhas 2026
              <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => importar(e.target.files?.[0])} />
            </label>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="block"><span className="label">Buscar lote ou nº da amostra</span>
            <input className="input h-10 w-64 py-1.5" value={busca} placeholder="MEI PCA 022/2026 ou 4426/2026" onChange={(e) => { setBusca(e.target.value); setPorAmostra(null); }}
              onKeyDown={(e) => { if (e.key === "Enter" && pareceAmostra) { e.preventDefault(); buscarAmostra(); } }} /></label>
          {pareceAmostra && <button type="button" className="btn-outline inline-flex h-10 items-center gap-1.5" onClick={buscarAmostra}><Search size={14} aria-hidden="true" />Lotes usados na amostra</button>}
          {aba === "validade" && (
            <label className="block"><span className="label">Mostrar</span>
              <select className="input h-10 py-1.5" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
                <option value="atencao">Para vencer e vencidos</option><option value="vencer">Para vencer</option><option value="vencido">Vencidos</option><option value="apto">Aptos ao uso</option><option value="todos">Todos</option>
              </select></label>
          )}
        </div>
        {aba !== "validade" && (
          <div className="flex gap-2">
            <button type="button" className="btn-outline inline-flex h-10 items-center gap-1.5" disabled={!doTipo.length} onClick={baixar}><Download size={15} aria-hidden="true" />Baixar planilha</button>
            {pode && <button type="button" className="btn-primary inline-flex h-10 items-center gap-1.5" onClick={() => setForm({ tipo: aba, inicial: null })}><Plus size={15} aria-hidden="true" />Novo registro</button>}
          </div>
        )}
      </div>
      {!pode && <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">Você consulta o CQA. Para registrar, a direção precisa marcar você como analista (Microbiologia › Papéis).</p>}

      {porAmostra && (
        porAmostra.carregando ? <p className="text-sm text-slate-500">Procurando os lotes da amostra…</p> : (
          <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <b className="text-sm text-slate-800">Lotes do CQA usados na amostra {porAmostra.amostra} ({porAmostra.ids.length})</b>
              <button type="button" className="btn-ghost h-8 px-2" aria-label="Fechar a busca da amostra" onClick={() => setPorAmostra(null)}><X size={15} /></button>
            </div>
            {porAmostra.ids.length ? (
              <div className="overflow-x-auto rounded-lg border bg-white">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr>{["Lote", "Registro", "Formulário", "Preparo", "Validade", "Condição"].map((h) => <th key={h} scope="col" className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
                  <tbody>
                    {registros.filter((r) => porAmostra.ids.includes(r.id)).map((r) => (
                      <tr key={r.id} className="cursor-pointer border-t hover:bg-slate-50" onClick={() => setAberto(r)}>
                        <th scope="row" className="px-3 py-2 text-left font-semibold"><button type="button" className="hover:underline" onClick={(e) => { e.stopPropagation(); setAberto(r); }}>{loteDe(r)}</button></th>
                        <td className="px-3 py-2">{itemDe(r)}</td>
                        <td className="px-3 py-2 text-xs text-slate-500">{tipoPorId(r.tipo)?.formulario}</td>
                        <td className="px-3 py-2">{dataBr(dataDe(r))}</td>
                        <td className="px-3 py-2">{dataBr(r.validade)}</td>
                        <td className={`px-3 py-2 font-semibold ${aprovado(r) ? "text-emerald-800" : "text-red-700"}`}>{ROTULO_COND[r.condicao] || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="text-xs text-slate-600">Nenhum lote do CQA ligado a essa amostra.</p>}
          </div>
        )
      )}
      {aba === "validade" ? (
        comValidade.length ? (
          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr>{["Lote", "Registro", "Formulário", "Preparo", "Validade", "Situação"].map((h) => <th key={h} scope="col" className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
              <tbody>
                {comValidade.map(({ r }) => (
                  <tr key={r.id} className="cursor-pointer border-t hover:bg-slate-50" onClick={() => setAberto(r)}>
                    <th scope="row" className="px-3 py-2.5 text-left font-semibold"><button type="button" className="hover:underline" onClick={(e) => { e.stopPropagation(); setAberto(r); }}>{loteDe(r)}</button></th>
                    <td className="px-3 py-2.5">{itemDe(r)}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-500">{tipoPorId(r.tipo)?.formulario}</td>
                    <td className="px-3 py-2.5">{dataBr(dataDe(r))}</td>
                    <td className="px-3 py-2.5">{dataBr(r.validade)}</td>
                    <td className="px-3 py-2.5"><ChipValidade validade={r.validade} hoje={hoje} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>{registros.length ? "Nenhum lote nessa situação." : "Nenhum registro no CQA ainda. Comece pelos cadastros (Meios e soluções, Água purificada…)."}</Empty>
      ) : doTipo.length ? (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500"><tr>{colunas(aba).map(([k, h]) => <th key={k} scope="col" className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {doTipo.map((r) => {
                const st = SITUACAO[r.situacao] || SITUACAO.AGUARDANDO;
                return (
                  <tr key={r.id} className="cursor-pointer border-t hover:bg-slate-50" onClick={() => setAberto(r)}>
                    <th scope="row" className="px-3 py-2.5 text-left font-semibold"><button type="button" className="hover:underline" onClick={(e) => { e.stopPropagation(); setAberto(r); }}>{loteDe(r)}</button></th>
                    <td className="px-3 py-2.5">{itemDe(r)}</td>
                    <td className="px-3 py-2.5">{dataBr(dataDe(r))}</td>
                    <td className="px-3 py-2.5">{r.validade ? <span className="flex flex-col gap-0.5"><span>{dataBr(r.validade)}</span>{aprovado(r) && <ChipValidade validade={r.validade} hoje={hoje} />}</span> : "—"}</td>
                    <td className={`px-3 py-2.5 font-semibold ${aprovado(r) ? "text-emerald-800" : "text-red-700"}`}>{ROTULO_COND[r.condicao] || "—"}</td>
                    <td className="px-3 py-2.5"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${st.classe}`}>{st.rotulo}</span></td>
                    <td className="px-3 py-2.5">{r.preparadoPorNome || r.preparadoPor}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <Empty>{busca ? "Nenhum registro com essa busca." : `Nenhum registro de ${tipoPorId(aba)?.nome.toLowerCase()} ainda.`}</Empty>}

      {form && (
        <FormCqa tipo={form.tipo} inicial={form.inicial} registros={registros} estoque={d.estoque || []} hoje={hoje} aoFechar={() => setForm(null)}
          aoGravado={(r) => gravado(r, form.inicial ? `Registro ${loteDe(r)} alterado. Volta para conferência.` : `Registro ${loteDe(r)} gravado. Aguardando conferência.`)} />
      )}
      {aberto && !form && (
        <Detalhe r={aberto} sou={d.sou} usuario={d.usuario} hoje={hoje} aoFechar={() => setAberto(null)}
          aoEditar={(r) => setForm({ tipo: r.tipo, inicial: r })}
          aoConferido={(r) => gravado(r, `Registro ${loteDe(r)} conferido.`)} />
      )}
    </section>
  );
}
