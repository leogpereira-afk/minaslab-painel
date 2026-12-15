// Formulário de um registro do CQA. Desenhado a partir de FORMULARIOS (cqa-regras.mjs):
// a mesma descrição que o servidor usa para limpar e conferir o que chega.
// Reagentes, cepas, kits e materiais são puxados do Estoque (Compras › Estoque):
// produto, lote, fornecedor e validade vêm do lote escolhido, sem redigitar.

import { useMemo, useState } from "react";
import { Plus, Search, Trash2, PackageSearch, X } from "lucide-react";
import { Modal } from "../../ui.jsx";
import {
  FORMULARIOS, MEIOS, MATERIAIS, GRADE_LAL, tipoPorId, meioPorId, prefixoDo, proximoLote, somarDias, conferirCqa,
  lotesEstoque, reagenteDoEstoque, situacaoValidade, aprovado, resumoCqa,
} from "../../../../supabase/functions/_shared/cqa-regras.mjs";
import { salvarCqa } from "../../../services/microbiologia.js";

const dataBr = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "—");
// Campo simples (um input) usa <label>; grupos de botões e tabelas usam <div role="group">,
// senão o rótulo do campo vira o nome do primeiro botão para o leitor de tela.
const Campo = ({ rotulo, children, className = "", grupo = false }) => (grupo
  ? <div role="group" aria-label={rotulo} className={`block ${className}`}><span className="label">{rotulo}</span>{children}</div>
  : <label className={`block ${className}`}><span className="label">{rotulo}</span>{children}</label>);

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

const CHIP_VAL = { apto: "bg-emerald-50 text-emerald-800", vencer: "bg-amber-100 text-amber-900", vencido: "bg-red-100 text-red-800", sem: "bg-slate-100 text-slate-600" };
export function ChipValidade({ validade, hoje }) {
  const s = situacaoValidade(validade, hoje);
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${CHIP_VAL[s.chave]}`}>{s.rotulo}{s.dias !== null && s.dias > 0 ? ` · ${s.dias} d` : ""}</span>;
}

// Lista de lotes do estoque para escolher (busca + mais perto de vencer primeiro).
function SeletorEstoque({ estoque, grupo, termos, hoje, aoEscolher, aoFechar }) {
  const [busca, setBusca] = useState("");
  const lista = useMemo(() => lotesEstoque(estoque, grupo, { termos, hoje, busca }).slice(0, 60), [estoque, grupo, termos, hoje, busca]);
  return (
    <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3">
      <div className="flex items-center gap-2">
        <span className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input autoFocus className="input h-10 py-1.5 pl-8 text-sm" placeholder="Buscar no estoque: produto, lote, código ML…" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar no estoque" />
        </span>
        <button type="button" className="btn-ghost h-10 px-2" onClick={aoFechar} aria-label="Fechar a busca no estoque"><X size={16} /></button>
      </div>
      <div className="max-h-64 overflow-auto rounded-lg border bg-white">
        {lista.map((l) => (
          <button key={l.id} type="button" disabled={l.vencido} onClick={() => aoEscolher(l)}
            className={`flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 border-b px-3 py-2 text-left text-xs last:border-b-0 ${l.vencido ? "cursor-not-allowed opacity-50" : "hover:bg-teal-50"}`}>
            <span className="min-w-0 flex-1 basis-48 font-semibold text-slate-800">{l.produto}</span>
            <span className="text-slate-600">Lote <b>{l.lote || "—"}</b></span>
            {l.codigoID && <span className="text-slate-500">{l.codigoID}</span>}
            <span className="text-slate-500">{l.fornecedor || ""}</span>
            <span className={l.vencido ? "font-semibold text-red-700" : "text-slate-600"}>val. {dataBr(l.validade)}{l.vencido ? " (vencido)" : ""}</span>
          </button>
        ))}
        {!lista.length && <p className="p-4 text-center text-xs text-slate-500">Nada no estoque com essa busca. Confira o cadastro em Compras › Estoque, ou digite o reagente à mão.</p>}
      </div>
    </div>
  );
}

// Lote de outro registro do CQA (ex.: lote do PCA usado na água; meio da cultura).
function SeletorCqa({ registros, tipoCqa, meio, valor, onChange, rotulo, hoje }) {
  const opcoes = registros.filter((r) => r.tipo === tipoCqa && r.loteInterno && (!meio || r.meio === meio))
    .sort((a, b) => Number(aprovado(b)) - Number(aprovado(a)) || String(b.preparadoEm || "").localeCompare(String(a.preparadoEm || "")));
  return (
    <span className="block">
      <input className="input h-10 py-1.5" list={`cqa-${rotulo}`} value={valor || ""} onChange={(e) => onChange(e.target.value)} placeholder="Escolha ou digite o lote" aria-label={rotulo} />
      <datalist id={`cqa-${rotulo}`}>
        {opcoes.slice(0, 40).map((r) => <option key={r.id} value={r.loteInterno}>{`${resumoCqa(r)} · ${aprovado(r) ? situacaoValidade(r.validade, hoje).rotulo : "reprovado"}`}</option>)}
      </datalist>
    </span>
  );
}

export default function FormCqa({ tipo, revisao, inicial, duplicadoDe, registros, estoque, hoje, aoFechar, aoGravado }) {
  const t = tipoPorId(tipo);
  const secoes = FORMULARIOS[tipo];
  const padrao = useMemo(() => {
    const o = { tipo };
    for (const s of secoes) for (const c of s.campos) if (c.def !== undefined) o[c.k] = c.def;
    if (secoes.some((s) => s.campos.some((c) => c.k === "preparadoEm"))) o.preparadoEm = hoje;
    return o;
  }, [secoes, tipo, hoje]);
  const [f, setF] = useState(() => {
    const x = { ...padrao, ...(inicial || {}) };
    // Novo registro ou cópia: validade sugerida já na abertura (preparo + dias usuais).
    if (!inicial?.id && !x.validade && x.preparadoEm) {
      const dias = x.tipo === "MEIO" ? meioPorId(x.meio)?.dias : ["AGUA", "CULTURA", "ESTERILIZACAO", "DESPIRO"].includes(x.tipo) ? 30 : null;
      if (dias) x.validade = somarDias(x.preparadoEm, dias);
    }
    return x;
  });
  const [validadeManual, setValidadeManual] = useState(!!inicial?.id);
  const [buscando, setBuscando] = useState(null); // chave do campo com o seletor do estoque aberto
  const [motivo, setMotivo] = useState("");
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState("");
  const editando = !!inicial?.id;
  const conferido = inicial?.situacao === "CONFERIDO";

  // Validade sugerida = data do preparo + dias usuais do meio (30, Trypan Blue 14; demais tipos 30).
  const sugerirValidade = (x) => {
    if (validadeManual || !x.preparadoEm) return x;
    const dias = x.tipo === "MEIO" ? meioPorId(x.meio)?.dias : ["AGUA", "CULTURA", "ESTERILIZACAO", "DESPIRO"].includes(x.tipo) ? 30 : null;
    return dias ? { ...x, validade: somarDias(x.preparadoEm, dias) } : x;
  };
  const set = (k) => (v) => {
    if (k === "validade") setValidadeManual(true);
    setF((x) => sugerirValidade({ ...x, [k]: v }));
  };

  const prefixo = prefixoDo(f);
  const sugestaoLote = prefixo ? proximoLote(registros, prefixo, Number(String(f.preparadoEm || hoje).slice(0, 4))) : "";
  const erros = conferirCqa({ ...f, loteInterno: f.loteInterno || sugestaoLote });
  const meio = meioPorId(f.meio);

  const escolherDoEstoque = (campo, l) => {
    setBuscando(null);
    if (campo.t === "reagentes") { setF((x) => ({ ...x, reagentes: [...(x.reagentes || []), reagenteDoEstoque(l)] })); return; }
    const v = String(l.validade || "").slice(0, 10);
    const extra = tipo === "CEPA" ? { especie: f.especie || l.produto, loteCepa: l.lote, fabricante: l.fornecedor, validade: v }
      : tipo === "MATERIAL" ? { loteFornecedor: l.lote, validade: v }
        : tipo === "KIT_LAL" ? { loteKit: l.lote, validade: v } : {};
    setValidadeManual(true);
    setF((x) => ({ ...x, [campo.k]: l.id, ...extra }));
  };

  const gravar = async () => {
    setGravando(true); setErro("");
    try {
      const salvo = await salvarCqa(f, inicial?.id || "", motivo, duplicadoDe?.id || "");
      aoGravado(salvo);
    } catch (e) { setErro(e.message); } finally { setGravando(false); }
  };

  const render = (c) => {
    const v = f[c.k];
    switch (c.t) {
      case "meio": return (
        <select className="input h-10 py-1.5" value={v || ""} onChange={(e) => set("meio")(e.target.value)} aria-label={c.r}>
          <option value="">Escolha…</option>
          {MEIOS.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
        </select>
      );
      case "material": return (
        <select className="input h-10 py-1.5" value={v || ""} onChange={(e) => set(c.k)(e.target.value)} aria-label={c.r}>
          <option value="">Escolha…</option>
          {MATERIAIS.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
      );
      case "lote": return (
        <span className="block">
          <input className="input h-10 py-1.5" value={v || ""} onChange={(e) => set(c.k)(e.target.value)} placeholder={sugestaoLote || "Nº do lote"} aria-label={c.r} />
          {!v && sugestaoLote && <span className="mt-0.5 block text-[11px] text-slate-500">Em branco, o sistema dá o próximo: <b>{sugestaoLote}</b></span>}
        </span>
      );
      case "opcao": return <Opcoes rotulo={c.r} valor={v} opcoes={c.op} onChange={set(c.k)} />;
      case "numero": return <input type="number" step="any" inputMode="decimal" className="input h-10 py-1.5" value={v ?? ""} onChange={(e) => set(c.k)(e.target.value)} aria-label={c.r} />;
      case "data": return <input type="date" className="input h-10 py-1.5" value={v || ""} onChange={(e) => set(c.k)(e.target.value)} aria-label={c.r} />;
      case "datahora": return <input type="datetime-local" className="input h-10 py-1.5" value={v || ""} onChange={(e) => set(c.k)(e.target.value)} aria-label={c.r} />;
      case "hora": return <input type="time" className="input h-10 py-1.5" value={v || ""} onChange={(e) => set(c.k)(e.target.value)} aria-label={c.r} />;
      case "cqa": return <SeletorCqa registros={registros} tipoCqa={c.tipoCqa} meio={c.meio} valor={v} onChange={set(c.k)} rotulo={c.r} hoje={hoje} />;
      case "cepaCqa": {
        const cepas = registros.filter((r) => r.tipo === "CEPA" && r.condicao === "APROVADO");
        return (
          <select className="input h-10 py-1.5" value={v || ""} aria-label={c.r}
            onChange={(e) => { const r = cepas.find((x) => x.id === e.target.value); setF((x) => ({ ...x, cepa: e.target.value, cepaNome: r ? `${r.especie} ${r.loteCepa}` : "" })); }}>
            <option value="">{cepas.length ? "Escolha a cepa cadastrada…" : "Cadastre a cepa em Cepas primeiro"}</option>
            {cepas.map((r) => <option key={r.id} value={r.id}>{r.especie} · {r.loteCepa} · val. {dataBr(r.validade)}</option>)}
          </select>
        );
      }
      case "estoque": {
        const l = estoque.find((x) => x.id === v);
        return buscando === c.k
          ? <SeletorEstoque estoque={estoque} grupo={c.grupo} termos={[]} hoje={hoje} aoEscolher={(x) => escolherDoEstoque(c, x)} aoFechar={() => setBuscando(null)} />
          : (
            <span className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-outline inline-flex h-10 items-center gap-1.5 text-sm" onClick={() => setBuscando(c.k)}><PackageSearch size={15} aria-hidden="true" />Puxar do estoque</button>
              {l ? <span className="text-xs text-slate-600">{l.produto} · lote <b>{l.lote}</b> · val. {dataBr(l.validade)}</span> : <span className="text-xs text-slate-500">Preenche lote, fornecedor e validade abaixo.</span>}
            </span>
          );
      }
      case "reagentes": {
        const linhas = v || [];
        const mudar = (i, k, val) => setF((x) => ({ ...x, reagentes: linhas.map((r, j) => (j === i ? { ...r, [k]: val } : r)) }));
        const aguas = registros.filter((r) => (r.tipo === "AGUA" || r.tipo === "MEIO") && r.loteInterno && aprovado(r));
        return (
          <div className="space-y-2">
            {!!linhas.length && (
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[760px] text-xs">
                  <thead className="bg-slate-50 text-left text-slate-500"><tr>{["Reagente", "Provedor", "Lote", "Validade", "Peso / volume", ""].map((h) => <th key={h} scope="col" className="px-2 py-1.5 font-semibold">{h}</th>)}</tr></thead>
                  <tbody>
                    {linhas.map((r, i) => {
                      const venc = r.validade && f.preparadoEm && r.validade < f.preparadoEm;
                      return (
                        <tr key={i} className="border-t">
                          <td className="min-w-[220px] px-2 py-1"><input className="input h-9 py-1 text-xs" title={r.produto} value={r.produto} onChange={(e) => mudar(i, "produto", e.target.value)} aria-label={`Reagente ${i + 1}`} />{r.codigo && <span className="text-[10px] text-slate-400">{r.codigo}{r.origem === "CQA" ? " · CQA" : ""}</span>}</td>
                          <td className="px-2 py-1"><input className="input h-9 py-1 text-xs" value={r.fornecedor} onChange={(e) => mudar(i, "fornecedor", e.target.value)} aria-label={`Provedor ${i + 1}`} /></td>
                          <td className="px-2 py-1"><input className="input h-9 py-1 text-xs" value={r.lote} onChange={(e) => mudar(i, "lote", e.target.value)} aria-label={`Lote ${i + 1}`} /></td>
                          <td className="px-2 py-1"><input type="date" className={`input h-9 py-1 text-xs ${venc ? "border-red-400 text-red-700" : ""}`} value={r.validade} onChange={(e) => mudar(i, "validade", e.target.value)} aria-label={`Validade ${i + 1}`} /></td>
                          <td className="px-2 py-1"><input className="input h-9 py-1 text-xs" value={r.quantidade} placeholder="23,50 g" onChange={(e) => mudar(i, "quantidade", e.target.value)} aria-label={`Peso ou volume ${i + 1}`} /></td>
                          <td className="px-1 py-1"><button type="button" className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700" aria-label={`Tirar ${r.produto}`} onClick={() => setF((x) => ({ ...x, reagentes: linhas.filter((_, j) => j !== i) }))}><Trash2 size={14} /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {buscando === c.k
              ? <SeletorEstoque estoque={estoque} grupo="reagente" termos={meio?.estoque || []} hoje={hoje} aoEscolher={(x) => escolherDoEstoque(c, x)} aoFechar={() => setBuscando(null)} />
              : (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-outline inline-flex h-9 items-center gap-1.5 text-xs" onClick={() => setBuscando(c.k)}><PackageSearch size={14} aria-hidden="true" />Puxar do estoque</button>
                  <select className="input h-9 w-auto py-1 text-xs" value="" aria-label="Usar lote preparado no CQA"
                    onChange={(e) => { const r = aguas.find((x) => x.id === e.target.value); if (r) setF((x) => ({ ...x, reagentes: [...linhas, { produto: r.tipo === "AGUA" ? "Água purificada" : meioPorId(r.meio)?.nome || "Solução", fornecedor: "MINASLAB", lote: r.loteInterno, codigo: "", validade: r.validade || "", quantidade: "", origem: "CQA" }] })); }}>
                    <option value="">+ Lote preparado no CQA (água, solução)…</option>
                    {aguas.slice(0, 40).map((r) => <option key={r.id} value={r.id}>{resumoCqa(r)} · val. {dataBr(r.validade)}</option>)}
                  </select>
                  <button type="button" className="btn-ghost inline-flex h-9 items-center gap-1 text-xs" onClick={() => setF((x) => ({ ...x, reagentes: [...linhas, { produto: "", fornecedor: "", lote: "", codigo: "", validade: "", quantidade: "" }] }))}><Plus size={13} aria-hidden="true" />Digitar à mão</button>
                </div>
              )}
          </div>
        );
      }
      case "itens": {
        const linhas = v || [];
        const mudar = (i, k, val) => setF((x) => ({ ...x, itens: linhas.map((r, j) => (j === i ? { ...r, [k]: val } : r)) }));
        return (
          <div className="space-y-2">
            {linhas.map((r, i) => (
              <div key={i} className="flex gap-2">
                <input type="number" className="input h-9 w-24 py-1 text-sm" value={r.quantidade ?? ""} onChange={(e) => mudar(i, "quantidade", e.target.value)} aria-label={`Quantidade ${i + 1}`} placeholder="Qtd." />
                <input className="input h-9 flex-1 py-1 text-sm" value={r.material} onChange={(e) => mudar(i, "material", e.target.value)} aria-label={`Material ${i + 1}`} placeholder="Ponteira 1 mL a 10 mL" />
                <button type="button" className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700" aria-label={`Tirar item ${i + 1}`} onClick={() => setF((x) => ({ ...x, itens: linhas.filter((_, j) => j !== i) }))}><Trash2 size={14} /></button>
              </div>
            ))}
            <button type="button" className="btn-outline inline-flex h-9 items-center gap-1 text-xs" onClick={() => setF((x) => ({ ...x, itens: [...linhas, { quantidade: "", material: "" }] }))}><Plus size={13} aria-hidden="true" />Adicionar material</button>
          </div>
        );
      }
      case "grade": {
        const g = v || {};
        const mudar = (k, i, val) => setF((x) => ({ ...x, grade: { ...g, [k]: [0, 1, 2, 3].map((j) => (j === i ? val : g[k]?.[j] || "")) } }));
        const lam = Number(f.sensibilidade) || 0.125;
        return (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-left text-slate-500"><tr><th scope="col" className="px-2 py-1.5">Diluição</th><th scope="col" className="px-2 py-1.5">EU/mL</th>{[1, 2, 3, 4].map((n) => <th key={n} scope="col" className="px-2 py-1.5">Ensaio {n}</th>)}</tr></thead>
              <tbody>
                {GRADE_LAL.map(([k, mult]) => (
                  <tr key={k} className="border-t">
                    <th scope="row" className="px-2 py-1.5 text-left">{k}</th>
                    <td className="px-2 py-1.5">{String(Math.round(lam * 8 * mult * 1000) / 1000).replace(".", ",")}</td>
                    {[0, 1, 2, 3].map((i) => <td key={i} className="px-2 py-1"><Opcoes rotulo={`${k} ensaio ${i + 1}`} valor={g[k]?.[i]} opcoes={[["P", "+"], ["N", "−"]]} onChange={(val) => mudar(k, i, val)} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      default: return <input className="input h-10 py-1.5" value={v || ""} placeholder={c.ph || ""} onChange={(e) => set(c.k)(e.target.value)} aria-label={c.r} />;
    }
  };

  return (
    <Modal titulo={`${editando ? `Alterar ID ${inicial.numero ?? "—"}` : duplicadoDe ? `Duplicar ID ${duplicadoDe.numero ?? "—"}` : "Novo registro"} · ${t.nome} (${revisao || t.formulario})`} aberto aoFechar={aoFechar} largura="max-w-4xl">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!erros.length) gravar(); }}>
        {duplicadoDe && (
          <p className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900">
            Cópia do ID {duplicadoDe.numero ?? "—"} ({duplicadoDe.loteInterno || "sem lote"}): vieram o meio, o volume, os reagentes e o equipamento.
            Lote, datas, validade e resultados ficaram em branco para este novo preparo. Confira se os lotes dos reagentes ainda são os do frasco em uso.
          </p>
        )}
        {secoes.map((s) => (
          <fieldset key={s.titulo} className="rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-xs font-bold uppercase tracking-wide text-slate-500">{s.titulo}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {s.campos.map((c) => <Campo key={c.k} grupo={["opcao", "reagentes", "itens", "grade", "estoque", "lote", "cqa"].includes(c.t)} rotulo={`${c.r}${c.req ? " *" : ""}`} className={c.col === 2 || ["reagentes", "itens", "grade", "estoque"].includes(c.t) ? "sm:col-span-2" : ""}>{render(c)}</Campo>)}
            </div>
          </fieldset>
        ))}
        {conferido && (
          <Campo rotulo="Motivo da alteração * (o registro volta para conferência)">
            <textarea className="input min-h-[60px] py-2" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por que o registro conferido está sendo alterado (fica na trilha de auditoria)" />
          </Campo>
        )}
        {!!erros.length && (
          <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {erros.map((x) => <li key={x}>• {x}</li>)}
          </ul>
        )}
        {erro && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{erro}</div>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <span className="text-xs text-slate-500">Quem registra e a hora ficam gravados pelo login. Outra pessoa confere depois.</span>
          <span className="flex gap-2">
            <button type="button" className="btn-outline" onClick={aoFechar}>Cancelar</button>
            <button type="submit" className="btn-primary" disabled={!!erros.length || gravando || (conferido && motivo.trim().length < 10)}>{gravando ? "Gravando…" : editando ? "Gravar alteração" : "Registrar"}</button>
          </span>
        </div>
      </form>
    </Modal>
  );
}
