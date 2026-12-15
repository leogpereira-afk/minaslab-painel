// Lançar (ou corrigir) um resultado no caderno de um parâmetro.
// O formulário muda conforme a família do parâmetro (P/A, contagem, placas, NMP,
// endotoxina, meio). O resultado é só PRÉ-VISUALIZADO aqui: o servidor recalcula.
// Antes de gravar, abre a confirmação "Tem certeza que deseja lançar o resultado de …?".

import { useMemo, useState } from "react";
import { CheckCircle2, AlertTriangle, XCircle, Clock, CircleDashed, X } from "lucide-react";
import { Modal } from "../../ui.jsx";
import { agoraLocal, dataHora } from "../../../lib/laboratorioEntradas.js";
import { calcularTudo, conferir, podeLancar, duplicataDoLancamento, varianteDe, memoriaCalculo, MIN_JUSTIFICATIVA } from "../../../../supabase/functions/_shared/mb-regras.mjs";
import { lancarResultado, corrigirResultado } from "../../../services/microbiologia.js";

const VAZIO = {
  entradaId: "", os: "", amostra: "", parametroFicha: "", incubadoEm: "", lidoEm: "", leituras: {}, leiturasExtras: {}, provas: {}, vidrarias: "", duplicata: false, leiturasDuplicata: {},
  branco: "", controlePositivo: "", controleNegativo: "", cepas: "", lotes: "", equipamentos: [], observacao: "", justificativa: "",
};

function Opcoes({ valor, opcoes, onChange, rotulo }) {
  return (
    <div role="group" aria-label={rotulo} className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-0.5">
      {opcoes.map(([v, t]) => (
        <button key={v} type="button" aria-pressed={valor === v} onClick={() => onChange(valor === v ? "" : v)}
          className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold ${valor === v ? "bg-brand text-white" : "text-slate-600 hover:bg-slate-50"}`}>{t}</button>
      ))}
    </div>
  );
}
const Campo = ({ rotulo, children, className = "" }) => <label className={`block ${className}`}><span className="label">{rotulo}</span>{children}</label>;
const Numero = ({ valor, onChange, rotulo, min = 0, max }) => (
  <input type="number" inputMode="decimal" step="any" min={min} max={max} className="input h-10 py-1.5" aria-label={rotulo} value={valor ?? ""} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />
);
const DataHora = ({ rotulo, valor, onChange }) => (
  <Campo rotulo={rotulo}>
    <span className="flex gap-1.5">
      <input type="datetime-local" className="input h-10 py-1.5 text-sm" value={valor || ""} onChange={(e) => onChange(e.target.value)} />
      <button type="button" className="btn-outline shrink-0 px-2.5 text-xs" onClick={() => onChange(agoraLocal())}><Clock size={13} aria-hidden="true" />Agora</button>
    </span>
  </Campo>
);
const expoente = (f) => (f === 1 ? "10⁰ (direta)" : f === 0.1 ? "10⁻¹" : f === 0.01 ? "10⁻²" : f === 0.001 ? "10⁻³" : `× ${f}`);

// Campos de leitura da família. "pre" separa amostra e duplicata (mesmo formulário).
function Leituras({ p, cfg, valor = {}, onChange, rotulo }) {
  const set = (k) => (v) => onChange({ ...valor, [k]: v });
  if (p.familia === "PA") return <Campo rotulo={rotulo || "Resultado"}><Opcoes rotulo="Resultado" valor={valor.resultado} onChange={set("resultado")} opcoes={[["A", "A · Ausência"], ["P", "P · Presença"]]} /></Campo>;
  if (p.familia === "MEIO") return (
    <div className="grid gap-3 sm:grid-cols-2">
      {[["produtividade", "Produtividade"], ["seletividade", "Seletividade"], ["especificidade", "Especificidade"], ["esterilidade", "Esterilidade"]].map(([k, t]) => (
        <Campo key={k} rotulo={t}><Opcoes rotulo={t} valor={valor[k]} onChange={set(k)} opcoes={[["C", "C · Conforme"], ["NC", "NC · Não conforme"]]} /></Campo>
      ))}
    </div>
  );
  if (p.familia === "UFC_FILTRACAO") return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Campo rotulo={`${rotulo ? `${rotulo} · ` : ""}Nº de colônias`}><Numero rotulo="Nº de colônias" valor={valor.colonias} onChange={set("colonias")} /></Campo>
      {cfg.volumeFixo ? <p className="self-end pb-2 text-xs text-slate-500">Contagem direta na placa ({cfg.unidade}).</p>
        : <Campo rotulo="Volume filtrado (mL)"><Numero rotulo="Volume filtrado" valor={valor.volume} onChange={set("volume")} /></Campo>}
      {p.confirmacao === "atipicas" && rotulo !== "Duplicata" && (
        <fieldset className="rounded-xl border border-slate-200 p-3 sm:col-span-2">
          <legend className="px-1 text-xs font-semibold text-slate-600">Colônias atípicas · verificação (em branco se não houver)</legend>
          <div className="grid grid-cols-3 gap-2">
            <Campo rotulo="Presuntivas"><Numero rotulo="Atípicas presuntivas" valor={valor.atipicasPresuntivas} onChange={set("atipicasPresuntivas")} /></Campo>
            <Campo rotulo="A confirmar"><Numero rotulo="Atípicas a confirmar" valor={valor.atipicasAConfirmar} onChange={set("atipicasAConfirmar")} /></Campo>
            <Campo rotulo="Confirmadas"><Numero rotulo="Atípicas confirmadas" valor={valor.atipicasConfirmadas} onChange={set("atipicasConfirmadas")} /></Campo>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">Resultado = (típicas + confirmadas ÷ a confirmar × presuntivas) ÷ volume × 100.</p>
        </fieldset>
      )}
    </div>
  );
  if (p.familia === "UFC_DIRETA") return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Campo rotulo={`${rotulo ? `${rotulo} · ` : ""}Contagem (colônias)`}><Numero rotulo={`${rotulo || ""} contagem`} valor={valor.colonias} onChange={set("colonias")} /></Campo>
      <Campo rotulo="Diluição (1 = direta; 0,1 = 10⁻¹)"><Numero rotulo={`${rotulo || ""} diluição`} valor={valor.diluicao ?? 1} onChange={set("diluicao")} /></Campo>
    </div>
  );
  if (p.familia === "UFC_PLACAS" && p.confirmacao === "coagulase") return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {[["tipicasPlaca", "Típicas na placa"], ["tipicasTestadas", "Típicas testadas"], ["tipicasPositivas", "Típicas coagulase +"],
          ["atipicasPlaca", "Atípicas na placa"], ["atipicasTestadas", "Atípicas testadas"], ["atipicasPositivas", "Atípicas coagulase +"]].map(([k, t]) => (
          <Campo key={k} rotulo={t}><Numero rotulo={`${rotulo || ""} ${t}`} valor={valor[k]} onChange={set(k)} /></Campo>
        ))}
        <Campo rotulo="Volume (mL)"><Numero rotulo={`${rotulo || ""} volume`} valor={valor.volume ?? cfg.volume ?? 1} onChange={set("volume")} /></Campo>
        <Campo rotulo="Diluição"><Numero rotulo={`${rotulo || ""} diluição`} valor={valor.diluicao ?? 1} onChange={set("diluicao")} /></Campo>
      </div>
      <p className="text-[11px] text-slate-500">Confirmadas = positivas ÷ testadas × na placa (típicas + atípicas); resultado = confirmadas ÷ (volume × diluição).</p>
    </div>
  );
  if (p.familia === "UFC_PLACAS") {
    const fatores = cfg.diluicoes || [1, 0.1];
    const dil = fatores.map((f) => (valor.diluicoes || []).find((d) => d.fator === f) || { fator: f, placas: ["", ""] });
    const setPlaca = (i, j) => (v) => onChange({ ...valor, diluicoes: dil.map((d, k) => (k === i ? { ...d, placas: d.placas.map((c, m) => (m === j ? v : c)) } : d)) });
    return (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {dil.map((d, i) => (
            <fieldset key={d.fator} className="rounded-xl border border-slate-200 p-3">
              <legend className="px-1 text-xs font-semibold text-slate-600">Diluição {expoente(d.fator)}</legend>
              <div className="grid grid-cols-2 gap-2">
                <Campo rotulo="Placa 1"><Numero rotulo={`Placa 1 diluição ${expoente(d.fator)}`} valor={d.placas[0]} onChange={setPlaca(i, 0)} /></Campo>
                <Campo rotulo="Placa 2"><Numero rotulo={`Placa 2 diluição ${expoente(d.fator)}`} valor={d.placas[1]} onChange={setPlaca(i, 1)} /></Campo>
              </div>
            </fieldset>
          ))}
        </div>
        <Campo rotulo="Volume inoculado (mL)" className="max-w-[200px]"><Numero rotulo="Volume inoculado" valor={valor.volume ?? cfg.volume ?? 1} onChange={set("volume")} /></Campo>
      </div>
    );
  }
  if (p.familia === "NMP") {
    const s = valor.series || ["", "", ""];
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Campo rotulo="Diluição inicial (mL)"><Numero rotulo={`${rotulo || ""} diluição inicial`} valor={valor.diluicao ?? cfg.nmpVolumeBase ?? 10} onChange={(v) => onChange({ ...valor, diluicao: v })} /></Campo>
        {[0, 1, 2].map((i) => (
          <Campo key={i} rotulo={`${rotulo ? `${rotulo} · ` : ""}${i + 1}ª série (tubos +)`}>
            <Numero rotulo={`${i + 1}ª série`} max={cfg.nmpTubos ?? 5} valor={s[i]} onChange={(v) => onChange({ ...valor, series: s.map((x, k) => (k === i ? v : x)) })} />
          </Campo>
        ))}
      </div>
    );
  }
  if (p.familia === "ENDOTOXINA") {
    const nomes = cfg.diluicoesLal || ["Direta", "1/2", "1/3"];
    const ds = nomes.map((n) => (valor.diluicoes || []).find((d) => d.nome === n) || { nome: n, d1: "", d2: "" });
    const setD = (i, k) => (v) => onChange({ ...valor, diluicoes: ds.map((d, j) => (j === i ? { ...d, [k]: v } : d)) });
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        {ds.map((d, i) => (
          <fieldset key={d.nome} className="rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-xs font-semibold text-slate-600">Diluição {d.nome}</legend>
            <div className="space-y-2">
              <Opcoes rotulo={`Amostra ${d.nome}`} valor={d.d1} onChange={setD(i, "d1")} opcoes={[["N", "N"], ["P", "P"]]} />
              <Opcoes rotulo={`Duplicata ${d.nome}`} valor={d.d2} onChange={setD(i, "d2")} opcoes={[["N", "N"], ["P", "P"]]} />
            </div>
          </fieldset>
        ))}
      </div>
    );
  }
  return null;
}

// Provas de confirmação e registros extras do caderno (TSI, catalase, hemólise…).
function Provas({ p, valor = {}, onChange }) {
  if (!p.provas?.length) return null;
  return (
    <fieldset className="rounded-xl border border-slate-200 p-3">
      <legend className="px-1 text-xs font-bold uppercase tracking-wide text-slate-500">Confirmação</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-3">
        {p.provas.map((x) => (
          <Campo key={x.id} rotulo={x.rotulo}>
            {x.numero
              ? <input type="number" className="input h-10 w-32 py-1.5" aria-label={x.rotulo} value={valor[x.id] ?? ""} onChange={(e) => onChange({ ...valor, [x.id]: e.target.value })} />
              : <Opcoes rotulo={x.rotulo} valor={valor[x.id]} onChange={(v) => onChange({ ...valor, [x.id]: v })} opcoes={x.opcoes} />}
          </Campo>
        ))}
      </div>
    </fieldset>
  );
}

const ICONE = { ok: [CheckCircle2, "text-emerald-700"], erro: [XCircle, "text-red-700"], alerta: [AlertTriangle, "text-amber-700"], pendente: [CircleDashed, "text-slate-400"] };

export default function FormLancamento({ parametro: p, versao, ano, amostras, equipamentos = [], sugestoes = {}, lotesCqa, inicial, modo = "lancar", aoFechar, aoGravado }) {
  const cfg = versao?.config || {};
  const [f, setF] = useState(() => ({ ...VAZIO, ...(inicial || {}) }));
  const [equip, setEquip] = useState("");
  const [motivo, setMotivo] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [conferi, setConferi] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState("");
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  const opcoes = useMemo(() => {
    const l = [...(amostras || [])];
    if (f.amostra && !l.some((a) => a.numero === f.amostra)) l.unshift({ entradaId: f.entradaId, os: f.os, numero: f.amostra, codigo: f.codigoAmostra || "" });
    return l;
  }, [amostras, f.amostra, f.entradaId, f.os, f.codigoAmostra]);
  const escolherAmostra = (chave) => {
    const a = opcoes.find((x) => `${x.entradaId}|${x.numero}` === chave);
    setF((x) => ({ ...x, entradaId: a?.entradaId || "", os: a?.os || "", amostra: a?.numero || "", codigoAmostra: a?.codigo || "" }));
  };

  const resultado = calcularTudo(p, cfg, f);
  const variante = varianteDe(p, cfg);
  const memoria = memoriaCalculo(p, cfg, f.leituras);
  const itens = conferir(p, cfg, f, ano, { lotesCqa });
  const dup = f.duplicata || p.familia === "ENDOTOXINA" ? duplicataDoLancamento(p, cfg, f) : null;
  const temAlerta = itens.some((i) => i.nivel === "alerta");
  const liberado = podeLancar(itens, f.justificativa) && (modo === "lancar" || motivo.trim().length >= MIN_JUSTIFICATIVA);
  const verbo = modo === "lancar" ? "lançar" : "corrigir";

  const gravar = async () => {
    setGravando(true); setErro("");
    try {
      const corpo = { ...f };
      const salvo = modo === "lancar" ? await lancarResultado(p.id, ano, corpo) : await corrigirResultado(p.id, ano, inicial.id, corpo, motivo);
      aoGravado(salvo);
    } catch (e) {
      setErro(e.message); setConfirmando(false);
    } finally { setGravando(false); }
  };

  return (
    <Modal titulo={`${modo === "lancar" ? "Lançar resultado" : "Corrigir resultado"} · ${p.nome}`} aberto aoFechar={aoFechar} largura="max-w-5xl">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <form className="min-w-0 flex-1 space-y-4" onSubmit={(e) => { e.preventDefault(); if (liberado) { setConferi(false); setConfirmando(true); } }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="OS e amostra *" className="sm:col-span-2">
              <select className="input h-10 py-1.5" value={f.amostra ? `${f.entradaId}|${f.amostra}` : ""} onChange={(e) => escolherAmostra(e.target.value)}>
                <option value="">Escolha a amostra…</option>
                {opcoes.map((a) => <option key={`${a.entradaId}|${a.numero}`} value={`${a.entradaId}|${a.numero}`}>{a.os} · {a.numero}{a.descricao ? ` · ${a.descricao}` : ""}</option>)}
              </select>
              {f.parametroFicha && <span className="mt-1 block text-[11px] text-slate-500">Ensaio da ficha: {f.parametroFicha}</span>}
            </Campo>
            {p.incubacao !== false && <DataHora rotulo="Incubação *" valor={f.incubadoEm} onChange={set("incubadoEm")} />}
            <DataHora rotulo="Leitura *" valor={f.lidoEm} onChange={set("lidoEm")} />
          </div>

          <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-xs font-bold uppercase tracking-wide text-slate-500">Leituras</legend>
            {p.resultados ? p.resultados.map((x, i) => (
              <div key={x.id} className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">{x.rotulo}</p>
                {i === 0
                  ? <Leituras p={p} cfg={cfg} rotulo={x.rotulo} valor={f.leituras} onChange={set("leituras")} />
                  : <Leituras p={p} cfg={cfg} rotulo={x.rotulo} valor={f.leiturasExtras?.[x.id]} onChange={(v) => setF((y) => ({ ...y, leiturasExtras: { ...(y.leiturasExtras || {}), [x.id]: v } }))} />}
              </div>
            )) : <Leituras p={p} cfg={cfg} valor={f.leituras} onChange={set("leituras")} />}
            {p.familia !== "ENDOTOXINA" && (
              <label className="flex min-h-[40px] items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={f.duplicata} onChange={(e) => set("duplicata")(e.target.checked)} />
                Amostra em duplicata (gera a verificação {p.familia === "PA" || p.familia === "MEIO" ? "P/A" : "do RLog"} automaticamente)
              </label>
            )}
            {f.duplicata && (p.familia !== "UFC_PLACAS" || p.confirmacao === "coagulase") && <Leituras p={p} cfg={cfg} rotulo="Duplicata" valor={f.leiturasDuplicata} onChange={set("leiturasDuplicata")} />}
            {f.duplicata && p.familia === "UFC_PLACAS" && p.confirmacao !== "coagulase" && <p className="text-xs text-slate-500">A duplicata usa as duas placas da primeira diluição (D1 e D2), sem redigitar.</p>}
          </fieldset>
          <Provas p={p} valor={f.provas} onChange={set("provas")} />

          {p.familia !== "MEIO" && (p.branco !== false || p.controles !== false) && (
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              {p.branco !== false && <Campo rotulo="Branco *"><Opcoes rotulo="Branco" valor={f.branco} onChange={set("branco")} opcoes={[["A", "Sem crescimento"], ["P", "Com crescimento"]]} /></Campo>}
              {p.controles !== false && <>
              <Campo rotulo="Controle positivo *"><Opcoes rotulo="Controle positivo" valor={f.controlePositivo} onChange={set("controlePositivo")} opcoes={[["POSITIVO", "Positivo"], ["NEGATIVO", "Negativo"]]} /></Campo>
              <Campo rotulo="Controle negativo *"><Opcoes rotulo="Controle negativo" valor={f.controleNegativo} onChange={set("controleNegativo")} opcoes={[["NEGATIVO", "Negativo"], ["POSITIVO", "Positivo"]]} /></Campo>
              </>}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo={p.id === "alim-sujidades" ? "Lote do meio" : "Lote do meio *"}>
              <input className="input h-10 py-1.5" list="mb-lotes" value={f.lotes} onChange={(e) => set("lotes")(e.target.value)} placeholder="Ex.: MEI LAU 045/2026" />
              <datalist id="mb-lotes">
                {(lotesCqa || []).filter((l) => l.tipo === "MEIO" && (l.condicao === "APROVADO") && (!l.validade || l.validade >= String(f.incubadoEm || f.lidoEm || "").slice(0, 10))).map((l) => <option key={l.id} value={l.loteInterno}>{`${l.resumo} · val. ${String(l.validade || "").split("-").reverse().join("/")}${l.situacao === "CONFERIDO" ? "" : " · aguardando conferência"}`}</option>)}
                {(sugestoes.lotes || []).map((x) => <option key={x} value={x} />)}
              </datalist>
              <span className="mt-0.5 block text-[11px] text-slate-500">Lotes liberados no CQA aparecem na lista. Mais de um: separe com “ / ”.</span>
            </Campo>
            {p.familia !== "MEIO" && p.controles !== false && (
              <Campo rotulo="Cepas dos controles">
                <input className="input h-10 py-1.5" list="mb-cepas" value={f.cepas} onChange={(e) => set("cepas")(e.target.value)} placeholder="Ex.: P: E. coli MRCEL2-11 · N: S. aureus MRCSA3-03" />
                <datalist id="mb-cepas">{(sugestoes.cepas || []).map((x) => <option key={x} value={x} />)}</datalist>
              </Campo>
            )}
            <div className="sm:col-span-2">
              <span className="label">Equipamentos</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {f.equipamentos.map((c) => (
                  <span key={c} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-xs font-semibold text-slate-700">{c}
                    <button type="button" className="rounded-full p-0.5 hover:bg-slate-200" aria-label={`Tirar ${c}`} onClick={() => set("equipamentos")(f.equipamentos.filter((x) => x !== c))}><X size={12} /></button></span>
                ))}
                <input className="input h-9 w-40 py-1 text-sm" list="mb-equip" placeholder="LAB075" value={equip} aria-label="Código do equipamento"
                  onChange={(e) => setEquip(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const c = equip.trim().toUpperCase(); if (c && !f.equipamentos.includes(c)) set("equipamentos")([...f.equipamentos, c]); setEquip(""); } }} />
                <datalist id="mb-equip">{equipamentos.map((e) => <option key={e.codigo} value={e.codigo}>{e.nome}</option>)}</datalist>
                <button type="button" className="btn-outline h-9 px-2.5 text-xs" onClick={() => { const c = equip.trim().toUpperCase(); if (c && !f.equipamentos.includes(c)) set("equipamentos")([...f.equipamentos, c]); setEquip(""); }}>Adicionar</button>
              </div>
            </div>
            <Campo rotulo="Vidrarias"><input className="input h-10 py-1.5" value={f.vidrarias || ""} onChange={(e) => set("vidrarias")(e.target.value)} placeholder="Ex.: PR002 / PR003" /></Campo>
            <Campo rotulo="Observação"><input className="input h-10 py-1.5" value={f.observacao} onChange={(e) => set("observacao")(e.target.value)} placeholder="Opcional" /></Campo>
            {temAlerta && (
              <Campo rotulo="Justificativa do alerta *" className="sm:col-span-2">
                <textarea className="input min-h-[64px] py-2" value={f.justificativa} onChange={(e) => set("justificativa")(e.target.value)} placeholder="O que aconteceu e o que foi feito (mínimo 10 letras)" />
              </Campo>
            )}
            {modo === "corrigir" && (
              <Campo rotulo="Motivo da correção *" className="sm:col-span-2">
                <textarea className="input min-h-[64px] py-2" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por que o lançamento está sendo corrigido (fica na trilha de auditoria)" />
              </Campo>
            )}
          </div>
          {erro && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{erro}</div>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <span className="text-xs text-slate-500">Analista: você (usuário logado) · data e hora do servidor</span>
            <div className="flex gap-2">
              <button type="button" className="btn-outline" onClick={aoFechar}>Cancelar</button>
              <button type="submit" className="btn-primary" disabled={!liberado}>{modo === "lancar" ? "Lançar resultado" : "Corrigir resultado"}</button>
            </div>
          </div>
        </form>

        <aside className="w-full shrink-0 space-y-3 rounded-xl border border-slate-200 p-4 lg:w-80" aria-label="Conferência automática">
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Resultado calculado</p>
            <p className={`font-display text-2xl font-bold ${resultado.erro ? "text-slate-400" : "text-slate-900"}`}>{resultado.erro ? "—" : resultado.texto}</p>
            {!resultado.erro && cfg.unidade && <p className="text-xs text-slate-500">{cfg.unidade}</p>}
            {!resultado.erro && memoria && (
              <details className="mt-1.5">
                <summary className="cursor-pointer text-xs text-teal-800">ver a conta</summary>
                <p className="mt-1 font-mono text-[11px] leading-snug text-slate-700">{memoria}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">{variante?.nome}{variante?.origem ? ` · ${variante.origem}` : ""}</p>
              </details>
            )}
            {dup && <p className="mt-1 text-xs text-slate-600">Duplicata: {dup.parecer.toLowerCase()}{dup.rlog !== undefined ? ` · RLog ${dup.rlog.toFixed(3).replace(".", ",")}${dup.limite !== undefined ? ` (limite ${String(dup.limite).replace(".", ",")})` : ""}` : ""}</p>}
          </div>
          <h3 className="text-sm font-semibold text-slate-800">Conferência automática</h3>
          <ul className="space-y-2 text-xs">
            {itens.map((i) => { const [Ic, cor] = ICONE[i.nivel]; return <li key={i.id} className="flex gap-2"><Ic size={14} className={`mt-0.5 shrink-0 ${cor}`} aria-hidden="true" /><span className={i.nivel === "erro" ? "text-red-800" : "text-slate-700"}>{i.texto}</span></li>; })}
          </ul>
          <p className="border-t pt-2 text-[11px] text-slate-500">Item vermelho bloqueia o lançamento; item amarelo exige justificativa.</p>
        </aside>
      </div>

      <Modal titulo={`Tem certeza que deseja ${verbo} o resultado de ${p.nome}?`} aberto={confirmando} aoFechar={() => !gravando && setConfirmando(false)} largura="max-w-lg">
        <div className="space-y-4">
          <p className="text-sm text-slate-500">Confira os dados antes de gravar no caderno {ano}.</p>
          <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-2 rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm">
            <dt className="text-slate-500">OS · amostra</dt><dd className="font-semibold">{f.os} · {f.amostra}</dd>
            <dt className="text-slate-500">Resultado</dt><dd className="font-bold text-teal-800">{resultado.texto} {cfg.unidade || ""}</dd>
            {p.familia !== "MEIO" && p.branco !== false && <><dt className="text-slate-500">Branco</dt><dd>{f.branco === "A" ? "Sem crescimento" : "Com crescimento"}</dd></>}
            {p.familia !== "MEIO" && p.controles !== false && <><dt className="text-slate-500">Controles</dt><dd>C+ {String(f.controlePositivo).toLowerCase()} · C− {String(f.controleNegativo).toLowerCase()}</dd></>}
            <dt className="text-slate-500">{p.incubacao === false ? "Leitura" : "Incubação → leitura"}</dt><dd>{p.incubacao === false ? dataHora(f.lidoEm) : `${dataHora(f.incubadoEm)} → ${dataHora(f.lidoEm)}`}</dd>
            {dup && <><dt className="text-slate-500">Duplicata</dt><dd>{dup.parecer}</dd></>}
            {modo === "corrigir" && <><dt className="text-slate-500">Motivo</dt><dd>{motivo}</dd></>}
          </dl>
          <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-teal-700" checked={conferi} onChange={(e) => setConferi(e.target.checked)} />Conferi os dados acima</label>
          <p className="text-xs text-slate-500">O resultado segue para aprovação. Depois de aprovado, qualquer alteração exige motivo e fica na trilha de auditoria.</p>
          <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
            <button type="button" className="btn-outline" onClick={() => setConfirmando(false)} disabled={gravando}>Voltar e revisar</button>
            <button type="button" className="btn-primary" disabled={!conferi || gravando} onClick={gravar}>{gravando ? "Gravando…" : `Sim, ${verbo} resultado`}</button>
          </div>
        </div>
      </Modal>
    </Modal>
  );
}
