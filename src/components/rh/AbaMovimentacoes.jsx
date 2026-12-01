// Aba Movimentações do RH (Ana, 01/12/2026). Cada solicitação feita à
// contabilidade vira uma linha: Solicitada → Para assinar → Assinada →
// Concluída (ou Cancelada). A ficha só muda no "Aplicar", na data em que vale.
// Regras em src/lib/rh/movimentacoes.js; gravação na casca (pages/RH.jsx).
// Spec: docs/superpowers/specs/2026-12-01-rh-movimentacoes-design.md

import { useMemo, useState } from "react";
import { Plus, FileText, Download, ArrowRight, CheckCircle2, Ban, Clock, PenLine, Inbox } from "lucide-react";
import { Card, Empty, Modal, SectionTitle, StatCard } from "../ui.jsx";
import { dataLonga } from "../../lib/format.js";
import { baixarPlanilha } from "../../lib/planilha.js";
import {
  TIPOS_MOV, ETAPAS_MOV, acoesDaEtapa, contagensMov, textoDePara, feriasComoRegistros,
  validarMovimentacao, planoAplicacao,
} from "../../lib/rh/movimentacoes.js";
import { temErro } from "../../lib/rh/feriasAgenda.js";
import { inicioDoHistorico } from "../../lib/rh/clt.js";
import { conferirAgendamento } from "./AbaFerias.jsx";
import { CampoCargo, SETORES } from "./AbaPessoas.jsx";

const VAZIO = { id: "", pessoaId: "", tipo: "", vale: "", obs: "", dados: {} };
const CHIP = { solicitada: "chip", para_assinar: "chip-warn", assinada: "chip-warn", concluida: "chip-ok", cancelada: "chip" };
const br = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const COLUNAS = [
  { chave: "vale", rotulo: "Vale em", tipo: "data" },
  { chave: "pessoa", rotulo: "Pessoa" },
  { chave: "tipo", rotulo: "Tipo" },
  { chave: "mudanca", rotulo: "Mudança" },
  { chave: "etapa", rotulo: "Etapa" },
  { chave: "obs", rotulo: "Observações" },
];

function Linha({ m, hojeISO, editavel, aoAcao, aoPdf, aoAbrir }) {
  const acoes = editavel ? acoesDaEtapa(m, hojeISO) : [];
  const futura = m.etapa === "assinada" && !acoes.includes("aplicar");
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border p-3 ${m.etapa === "cancelada" ? "bg-slate-50" : ""}`} style={{ borderColor: "var(--hairline)" }}>
      <span className={`${CHIP[m.etapa] || "chip"} shrink-0`}>{ETAPAS_MOV[m.etapa]?.rotulo || m.etapa}</span>
      <button type="button" className="min-w-0 flex-1 basis-64 text-left" onClick={() => aoAbrir(m)}>
        <span className={`block font-display text-sm font-medium text-slate-900 ${m.etapa === "cancelada" ? "line-through" : ""}`}>
          {TIPOS_MOV[m.tipo]?.rotulo || m.tipo} · {m.pessoaNome || "—"}
        </span>
        <span className="block text-xs text-slate-500">
          {[textoDePara(m), m.vale && `vale em ${br(m.vale)}`, futura && `aplica em ${br(m.vale)}`].filter(Boolean).join(" · ")}
        </span>
      </button>
      <span className="flex items-center gap-1">
        {m.docSolicitacaoId && (
          <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => aoPdf(m.docSolicitacaoId)} title="PDF da solicitação"><FileText size={14} /> Solicitação</button>
        )}
        {m.docAssinadoId && (
          <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => aoPdf(m.docAssinadoId)} title="Documento da contabilidade"><FileText size={14} /> Contabilidade</button>
        )}
      </span>
      {acoes.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {acoes.includes("para_assinar") && <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => aoAcao("para_assinar", m)}>Para assinar <ArrowRight size={13} /></button>}
          {acoes.includes("assinada") && <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => aoAcao("assinada", m)}><PenLine size={13} /> Assinada…</button>}
          {acoes.includes("aplicar") && <button type="button" className="btn-primary px-2 py-1 text-xs" onClick={() => aoAcao("aplicar", m)}><CheckCircle2 size={13} /> Aplicar</button>}
          {acoes.includes("editar") && <button type="button" className="btn-outline px-2 py-1 text-xs" onClick={() => aoAcao("editar", m)}>Editar</button>}
          {acoes.includes("cancelar") && <button type="button" className="btn-outline px-2 py-1 text-xs text-bad-700" onClick={() => aoAcao("cancelar", m)}><Ban size={13} /> Cancelar</button>}
        </span>
      )}
    </div>
  );
}

function CamposDoTipo({ form, set, pessoa }) {
  const d = form.dados || {};
  const campo = (k) => (e) => set({ ...form, dados: { ...d, [k]: e.target.value } });
  const data = (k, rot) => (
    <div><label className="label" htmlFor={`mov-${k}`}>{rot}</label><input id={`mov-${k}`} type="date" className="input" value={d[k] || ""} onChange={campo(k)} /></div>
  );
  const atual = (k) => pessoa && <p className="mt-1 text-xs text-slate-500">Na ficha hoje: {String(pessoa[k] ?? "") || "sem registro"}</p>;
  switch (form.tipo) {
    case "ferias":
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          {data("inicio", "Início")}
          {data("retorno", "Retorno (dia em que volta)")}
          <div><label className="label" htmlFor="mov-abono">Abono (dias vendidos)</label><input id="mov-abono" type="number" min="0" max="10" className="input" value={d.abonoDias || ""} onChange={campo("abonoDias")} /></div>
        </div>
      );
    case "rescisao":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          {data("data", "Data do desligamento")}
          <div><label className="label" htmlFor="mov-motivo">Motivo</label><input id="mov-motivo" className="input" value={d.motivo || ""} onChange={campo("motivo")} placeholder="Ex.: pedido de demissão" /></div>
        </div>
      );
    case "funcao":
      return <div><CampoCargo id="mov-cargo" valor={d.cargo || ""} aoMudar={campo("cargo")} />{atual("cargo")}</div>;
    case "setor":
      return (
        <div>
          <label className="label" htmlFor="mov-setor">Novo setor</label>
          <select id="mov-setor" className="select" value={d.setor || ""} onChange={campo("setor")}>
            <option value="">escolha</option>
            {SETORES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {atual("setor")}
        </div>
      );
    case "salario":
      return (
        <div>
          <label className="label" htmlFor="mov-salario">Novo salário (R$)</label>
          <input id="mov-salario" className="input" inputMode="decimal" value={d.salario || ""} onChange={campo("salario")} placeholder="Ex.: 2.500,00" />
          {atual("salario")}
        </div>
      );
    case "afastamento":
      return (
        <div className="grid gap-3 sm:grid-cols-3">
          {data("inicio", "Início")}
          {data("previsaoVolta", "Previsão de volta")}
          <div><label className="label" htmlFor="mov-motivo">Motivo</label><input id="mov-motivo" className="input" value={d.motivo || ""} onChange={campo("motivo")} /></div>
        </div>
      );
    case "outro":
      return <div><label className="label" htmlFor="mov-desc">O que é</label><input id="mov-desc" className="input" value={d.descricao || ""} onChange={campo("descricao")} /></div>;
    default:
      return null;
  }
}

function FormMov({ form, setForm, pessoas, movimentacoes, ferias, hojeISO, salvando, aoSalvar, aoFechar }) {
  const [pdf, setPdf] = useState(null);
  const pessoa = pessoas.find((p) => p.id === form.pessoaId) || null;
  const achados = useMemo(() => {
    const base = validarMovimentacao(form);
    if (form.tipo !== "ferias" || !pessoa) return base;
    const [a, m, d] = hojeISO.split("-").map(Number);
    const registros = [
      ...(ferias || []).filter((f) => f.pessoaId === pessoa.id),
      ...feriasComoRegistros(movimentacoes, pessoa.id, form.id),
    ];
    const { achados: deFerias } = conferirAgendamento(
      { id: "", inicio: form.dados?.inicio || "", retorno: form.dados?.retorno || "", abonoDias: form.dados?.abonoDias || 0 },
      pessoa, registros, new Date(a, m - 1, d), inicioDoHistorico(ferias || []),
    );
    return [...base, ...deFerias];
  }, [form, pessoa, ferias, movimentacoes, hojeISO]);
  const travado = temErro(achados);
  const set = (campo) => (e) => setForm({ ...form, [campo]: e.target.value, ...(campo === "tipo" ? { dados: {} } : {}) });
  return (
    <Modal titulo={form.id ? "Editar movimentação" : "Nova movimentação"} aberto aoFechar={aoFechar} largura="max-w-2xl">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!travado && !salvando) aoSalvar(form, pdf); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="mov-pessoa">Pessoa</label>
            <select id="mov-pessoa" className="select" value={form.pessoaId} onChange={set("pessoaId")} disabled={!!form.id}>
              <option value="">escolha</option>
              {pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="mov-tipo">Tipo</label>
            <select id="mov-tipo" className="select" value={form.tipo} onChange={set("tipo")} disabled={!!form.id}>
              <option value="">escolha</option>
              {Object.entries(TIPOS_MOV).map(([k, t]) => <option key={k} value={k}>{t.rotulo}</option>)}
            </select>
          </div>
        </div>
        {form.tipo && <CamposDoTipo form={form} set={setForm} pessoa={pessoa} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="mov-vale">Vale a partir de</label>
            <input id="mov-vale" type="date" className="input" value={form.vale} onChange={set("vale")} />
            <p className="mt-1 text-xs text-slate-500">A ficha só muda nesta data, quando você clicar em Aplicar.</p>
          </div>
          {!form.id && (
            <div>
              <label className="label" htmlFor="mov-pdf">PDF da solicitação (opcional)</label>
              <input id="mov-pdf" type="file" accept="application/pdf,.pdf" className="input" onChange={(e) => setPdf(e.target.files?.[0] || null)} />
            </div>
          )}
        </div>
        <div><label className="label" htmlFor="mov-obs">Observações</label><textarea id="mov-obs" rows={2} className="input" value={form.obs || ""} onChange={set("obs")} /></div>
        {form.tipo && form.pessoaId && achados.length > 0 && (
          <ul className="space-y-1 text-sm">
            {achados.map((a, i) => <li key={i} className={a.nivel === "erro" ? "text-bad-700" : "text-warn-700"}>{a.texto}</li>)}
          </ul>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-outline" onClick={aoFechar}>Voltar</button>
          <button type="submit" className="btn-primary" disabled={salvando || travado}>{salvando ? "Gravando…" : form.id ? "Gravar" : "Registrar solicitação"}</button>
        </div>
      </form>
    </Modal>
  );
}

function ModalEtapa({ acao, m, pessoa, ferias, salvando, aoConfirmar, aoFechar, hojeISO }) {
  const [pdf, setPdf] = useState(null);
  const [motivo, setMotivo] = useState("");
  const titulos = { para_assinar: "Voltou da contabilidade para assinar", assinada: "Documento assinado", cancelar: "Cancelar movimentação", aplicar: "Aplicar na ficha" };
  const vaiAplicar = acao === "aplicar" || (acao === "assinada" && m.vale && m.vale <= hojeISO);
  const plano = vaiAplicar && pessoa ? planoAplicacao(m, pessoa, { ferias }) : null;
  const fmt = (v) => (v == null || v === "" ? "sem registro" : String(v));
  return (
    <Modal titulo={`${titulos[acao]} — ${m.pessoaNome}`} aberto aoFechar={aoFechar}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!salvando) aoConfirmar({ pdf, motivo }); }}>
        <p className="text-sm text-slate-700">{TIPOS_MOV[m.tipo]?.rotulo} · {textoDePara(m)} · vale em {br(m.vale)}</p>
        {(acao === "para_assinar" || acao === "assinada") && (
          <div>
            <label className="label" htmlFor="et-pdf">{acao === "assinada" ? "PDF assinado" : "PDF que a contabilidade mandou"} (opcional)</label>
            <input id="et-pdf" type="file" accept="application/pdf,.pdf" className="input" onChange={(e) => setPdf(e.target.files?.[0] || null)} />
            {acao === "assinada" && !pdf && !m.docAssinadoId && <p className="mt-1 text-xs text-warn-700">Sem o PDF assinado anexado. Dá para gravar assim mesmo.</p>}
          </div>
        )}
        {acao === "assinada" && !vaiAplicar && (
          <p className="rounded-lg bg-slate-50 p-2 text-sm text-slate-700">Vale em {br(m.vale)}: a ficha não muda agora. No dia, ela aparece em <b>Para aplicar hoje</b>.</p>
        )}
        {plano && (
          <div className="rounded-lg bg-brand-50 p-2 text-sm text-slate-800">
            {plano.acao === "ficha" && <>Na ficha: <b>{fmt(plano.atual)}</b> → <b>{fmt(plano.para)}</b>{plano.divergente && <span className="block text-xs text-warn-700">A ficha mudou desde o pedido (era {fmt(plano.de)}). Vou pedir confirmação.</span>}</>}
            {plano.acao === "desligar" && <>A pessoa será <b>desligada</b> em {br(m.dados?.data || m.vale)}.</>}
            {plano.acao === "ferias" && <>As férias entram na aba Férias.</>}
            {plano.acao === "ligarFerias" && <>Essas férias já estão na aba Férias: só vou ligar as duas.</>}
            {plano.acao === "historico" && <>Entra no histórico da pessoa.</>}
            {plano.acao === "nada" && <>Nada muda na ficha: {plano.motivo}</>}
            {plano.acao === "bloqueado" && <span className="text-bad-700">{plano.motivo}</span>}
          </div>
        )}
        {acao === "cancelar" && (
          <div>
            <label className="label" htmlFor="et-motivo">Motivo do cancelamento</label>
            <textarea id="et-motivo" rows={2} className="input" required autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-outline" onClick={aoFechar}>Voltar</button>
          <button type="submit" className="btn-primary" disabled={salvando || (acao === "cancelar" && !motivo.trim()) || (acao === "aplicar" && plano?.acao === "bloqueado")}>
            {salvando ? "Gravando…" : acao === "cancelar" ? "Cancelar movimentação" : vaiAplicar ? "Gravar e aplicar" : "Gravar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Detalhe({ m, aoPdf, aoFechar }) {
  return (
    <Modal titulo={`${TIPOS_MOV[m.tipo]?.rotulo || m.tipo} — ${m.pessoaNome}`} aberto aoFechar={aoFechar}>
      <div className="space-y-3 text-sm">
        <p>{textoDePara(m)}{m.vale ? ` · vale em ${br(m.vale)}` : ""}</p>
        {m.obs && <p className="text-slate-600">Obs.: {m.obs}</p>}
        {m.motivoCancelamento && <p className="text-bad-700">Cancelada: {m.motivoCancelamento}</p>}
        <div className="flex gap-2">
          {m.docSolicitacaoId && <button type="button" className="btn-outline py-1 text-xs" onClick={() => aoPdf(m.docSolicitacaoId)}><FileText size={14} /> Solicitação</button>}
          {m.docAssinadoId && <button type="button" className="btn-outline py-1 text-xs" onClick={() => aoPdf(m.docAssinadoId)}><FileText size={14} /> Contabilidade</button>}
        </div>
        <ol className="space-y-1 border-l pl-3" style={{ borderColor: "var(--hairline)" }}>
          {(m.historico || []).map((h, i) => (
            <li key={i}><b>{ETAPAS_MOV[h.etapa]?.rotulo || h.etapa}</b> · {dataLonga(h.em)}{h.por ? ` · ${h.por}` : ""}{h.obs ? ` · ${h.obs}` : ""}</li>
          ))}
        </ol>
      </div>
    </Modal>
  );
}

export default function AbaMovimentacoes({
  movimentacoes, pessoas, ativos, ferias, hojeISO, editavel, salvando, pessoaInicial = "",
  gravarMovimentacao, mudarEtapa, aplicarMovimentacao, abrirPdfMov,
}) {
  const [recorte, setRecorte] = useState("andamento"); // andamento | aplicar | para_assinar | mes | todas | <etapa>
  const [tipo, setTipo] = useState("");
  const [pessoaId, setPessoaId] = useState(pessoaInicial);
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [form, setForm] = useState(null);
  const [etapa, setEtapa] = useState(null); // { acao, m }
  const [detalhe, setDetalhe] = useState(null);

  const c = useMemo(() => contagensMov(movimentacoes, hojeISO), [movimentacoes, hojeISO]);
  const lista = useMemo(() => {
    const mes = hojeISO.slice(0, 7);
    return (movimentacoes || [])
      .filter((m) => {
        if (recorte === "andamento") return !ETAPAS_MOV[m.etapa]?.final;
        if (recorte === "aplicar") return acoesDaEtapa(m, hojeISO).includes("aplicar");
        if (recorte === "para_assinar") return m.etapa === "para_assinar";
        if (recorte === "mes") return m.etapa === "concluida" && String(m.aplicadaEm || m.vale || "").slice(0, 7) === mes;
        return true;
      })
      .filter((m) => !tipo || m.tipo === tipo)
      .filter((m) => !pessoaId || m.pessoaId === pessoaId)
      .filter((m) => (!de || (m.vale || "") >= de) && (!ate || (m.vale || "") <= ate))
      .sort((a, b) => String(b.vale || "").localeCompare(String(a.vale || "")));
  }, [movimentacoes, recorte, tipo, pessoaId, de, ate, hojeISO]);

  const baixar = () => {
    baixarPlanilha({
      nome: "rh-movimentacoes",
      titulo: "Movimentações do RH",
      colunas: COLUNAS,
      linhas: lista.map((m) => ({
        vale: m.vale, pessoa: m.pessoaNome, tipo: TIPOS_MOV[m.tipo]?.rotulo || m.tipo,
        mudanca: textoDePara(m), etapa: ETAPAS_MOV[m.etapa]?.rotulo || m.etapa,
        obs: [m.obs, m.motivoCancelamento && `Cancelada: ${m.motivoCancelamento}`].filter(Boolean).join(" · "),
      })),
    });
  };

  const aoAcao = (acao, m) => {
    if (acao === "editar") return setForm({ ...VAZIO, ...m, dados: { ...(m.dados || {}) } });
    setEtapa({ acao, m });
  };
  const confirmarEtapa = async ({ pdf, motivo }) => {
    const { acao, m } = etapa;
    const ok = acao === "aplicar"
      ? await aplicarMovimentacao(m.id)
      : await mudarEtapa(m.id, acao === "cancelar" ? "cancelada" : acao, { pdf, motivo });
    if (ok) setEtapa(null);
  };
  const recortes = [
    ["aplicar", "Para aplicar hoje", c.paraAplicar, c.paraAplicar ? "bad" : "neutral", Clock],
    ["andamento", "Em andamento", c.emAndamento, c.emAndamento ? "brand" : "neutral", Inbox],
    ["para_assinar", "Para assinar", c.paraAssinar, c.paraAssinar ? "warn" : "neutral", PenLine],
    ["mes", "Concluídas no mês", c.concluidasNoMes, "ok", CheckCircle2],
  ];

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {recortes.map(([v, rot, n, tom, Ic]) => (
          <StatCard key={v} rotulo={rot} valor={String(n)} tom={tom} icone={Ic} onClick={() => setRecorte(recorte === v ? "todas" : v)} ativo={recorte === v} />
        ))}
      </div>
      <Card>
        <SectionTitle
          titulo="Movimentações"
          sub="Cada pedido à contabilidade, do pedido até a ficha"
          acao={editavel && (
            <button type="button" className="btn-primary" onClick={() => setForm({ ...VAZIO, pessoaId: pessoaId || "" })}>
              <Plus size={16} /> Nova movimentação
            </button>
          )}
        />
        <div className="mb-4 flex flex-wrap items-end gap-2">
          <select aria-label="Etapa" className="select w-auto" value={recorte} onChange={(e) => setRecorte(e.target.value)}>
            <option value="andamento">Em andamento</option>
            <option value="aplicar">Para aplicar hoje</option>
            <option value="para_assinar">Para assinar</option>
            <option value="mes">Concluídas no mês</option>
            <option value="todas">Todas</option>
          </select>
          <select aria-label="Tipo" className="select w-auto" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos os tipos</option>
            {Object.entries(TIPOS_MOV).map(([k, t]) => <option key={k} value={k}>{t.rotulo}</option>)}
          </select>
          <select aria-label="Pessoa" className="select w-auto" value={pessoaId} onChange={(e) => setPessoaId(e.target.value)}>
            <option value="">Todas as pessoas</option>
            {pessoas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
          <label className="text-xs text-slate-500">de <input type="date" className="input w-auto" value={de} onChange={(e) => setDe(e.target.value)} /></label>
          <label className="text-xs text-slate-500">até <input type="date" className="input w-auto" value={ate} onChange={(e) => setAte(e.target.value)} /></label>
          <button type="button" className="btn-outline" onClick={baixar} disabled={!lista.length}><Download size={16} /> Baixar planilha</button>
        </div>
        {lista.length === 0 ? (
          <Empty>Nenhuma movimentação neste filtro.</Empty>
        ) : (
          <div className="space-y-2">
            {lista.map((m) => (
              <Linha key={m.id} m={m} hojeISO={hojeISO} editavel={editavel} aoAcao={aoAcao} aoPdf={abrirPdfMov} aoAbrir={setDetalhe} />
            ))}
          </div>
        )}
      </Card>

      {form && (
        <FormMov
          form={form} setForm={setForm} pessoas={form.id ? pessoas : ativos} movimentacoes={movimentacoes} ferias={ferias}
          hojeISO={hojeISO} salvando={salvando}
          aoSalvar={async (f, pdf) => { const ok = await gravarMovimentacao(f, { pdf }); if (ok) setForm(null); }}
          aoFechar={() => setForm(null)}
        />
      )}
      {etapa && (
        <ModalEtapa
          acao={etapa.acao} m={etapa.m} pessoa={pessoas.find((p) => p.id === etapa.m.pessoaId)} ferias={ferias}
          hojeISO={hojeISO} salvando={salvando} aoConfirmar={confirmarEtapa} aoFechar={() => setEtapa(null)}
        />
      )}
      {detalhe && <Detalhe m={detalhe} aoPdf={abrirPdfMov} aoFechar={() => setDetalhe(null)} />}
    </div>
  );
}
