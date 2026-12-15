// Laboratório › Microbiologia — Cadernos de análise (carta controle).
// Substitui as planilhas CA-MB de Água, Alimentos, Ar ambiente e Meios de cultura.
//   Amostras a analisar: o que entrou nas Entradas de amostras com ensaio de micro
//     (da Ficha de Coleta), com o botão Lançar levando ao caderno certo.
//   Cadernos: um por parâmetro e matriz, no ano escolhido.
//   Verificações: precisão da duplicata (UFC, NMP, P/A, Endotoxina), como as abas VERIFICAÇÃO.
//   Rastreabilidade (aprovador, Qualidade, direção): quem lançou, alterou e aprovou.
//   Parâmetros (Qualidade): tabela NMP, tempo de incubação, faixa contável, limite do RLog, documento.
//   CQA: preparo e liberação de lotes (meios, água, cepas, culturas, materiais), validade (FM-LAB-077).
//   Papéis (direção): quem é analista, aprovador e Qualidade.
// Regras em supabase/functions/_shared/mb-regras.mjs; dados pela Edge Function ml-microbiologia.

import { Paginacao } from "../qualidade/comum.jsx";
import { usePagina } from "./paginas.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlaskConical, BookOpen, Users, CalendarPlus, Upload, Link2 } from "lucide-react";
import { Segmented, CarregandoModulo, ErroModulo, Modal, Aviso, Empty } from "../../ui.jsx";
import { dataHora } from "../../../lib/laboratorioEntradas.js";
import { MATRIZES, FAMILIAS, nomeMatriz } from "../../../../supabase/functions/_shared/mb-regras.mjs";
import { lerPainel, lerPapeis, salvarPapeis, abrirAno, importarCadernos, vincularImportados } from "../../../services/microbiologia.js";
import CadernoParametro from "./CadernoParametro.jsx";
import Rastreabilidade from "./Rastreabilidade.jsx";
import Verificacoes from "./Verificacoes.jsx";
import Cqa from "./Cqa.jsx";
import Parametros from "./Parametros.jsx";

const CURTO = { UFC_FILTRACAO: "UFC", UFC_PLACAS: "UFC", NMP: "NMP", PA: "P/A", ENDOTOXINA: "LAL", MEIO: "Meio" };

function Papeis({ aoFechar, aoSalvo }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [sel, setSel] = useState({ analistas: [], aprovadores: [], qualidade: [] });
  const [gravando, setGravando] = useState(false);
  useEffect(() => { lerPapeis().then((r) => { setD(r); setSel({ analistas: r.analistas, aprovadores: r.aprovadores, qualidade: r.qualidade }); }).catch((e) => setErro(e.message)); }, []);
  const alternar = (k, u) => setSel((s) => ({ ...s, [k]: s[k].includes(u) ? s[k].filter((x) => x !== u) : [...s[k], u] }));
  const salvar = async () => {
    setGravando(true); setErro("");
    try { await salvarPapeis(sel.analistas, sel.aprovadores, sel.qualidade); aoSalvo(); } catch (e) { setErro(e.message); } finally { setGravando(false); }
  };
  const COLS = [["analistas", "Analista", "lança resultados"], ["aprovadores", "Aprovador", "aprova e corrige"], ["qualidade", "Qualidade", "versões e virada de ano"]];
  return (
    <Modal titulo="Papéis da Microbiologia" aberto aoFechar={aoFechar} largura="max-w-2xl">
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">Quem lança, quem aprova e quem cuida do cadastro dos parâmetros. A direção já tem os três. Quem lançou não aprova o próprio resultado.</p>
        {erro && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{erro}</div>}
        {!d && !erro && <p className="text-slate-500">Carregando contas…</p>}
        {d && (
          <div className="max-h-[55vh] overflow-auto rounded-xl border">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                <tr><th scope="col" className="px-3 py-2">Pessoa</th>{COLS.map(([k, t, s]) => <th key={k} scope="col" className="px-3 py-2 text-center">{t}<span className="block font-normal">{s}</span></th>)}</tr>
              </thead>
              <tbody>
                {d.contas.map((c) => (
                  <tr key={c.usuario} className="border-t">
                    <td className="px-3 py-2"><b>{c.nome}</b> <span className="text-slate-400">({c.usuario})</span>{c.papel === "direcao" && <span className="ml-1 rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-white">direção</span>}</td>
                    {COLS.map(([k, t]) => <td key={k} className="px-3 py-2 text-center"><input type="checkbox" className="h-4 w-4 accent-teal-700" checked={sel[k].includes(c.usuario)} onChange={() => alternar(k, c.usuario)} aria-label={`${c.nome}: ${t}`} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex justify-end gap-2 border-t pt-3">
          <button type="button" className="btn-outline" onClick={aoFechar}>Cancelar</button>
          <button type="button" className="btn-primary" disabled={!d || gravando} onClick={salvar}>{gravando ? "Gravando…" : "Gravar papéis"}</button>
        </div>
      </div>
    </Modal>
  );
}

export default function Microbiologia() {
  const [ano, setAno] = useState(() => new Date().getFullYear());
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [aba, setAba] = useState("fila");
  const [matriz, setMatriz] = useState("AGUA");
  const [caderno, setCaderno] = useState(null); // { parametro, prefill }
  const [papeis, setPapeis] = useState(false);
  const [virada, setVirada] = useState(false);
  const [escolher, setEscolher] = useState(null); // amostra sem parâmetros: escolher o caderno
  const [aviso, setAviso] = useState(null);
  const [verLancadas, setVerLancadas] = useState(false);
  const [vinculando, setVinculando] = useState(false);
  const carregar = useCallback(() => { setErro(""); lerPainel(ano, verLancadas).then(setD).catch((e) => setErro(e.message)); }, [ano, verLancadas]);
  useEffect(() => { carregar(); }, [carregar]);

  const amostrasDaMatriz = useMemo(() => {
    const m = {};
    for (const f of d?.fila || []) (m[f.matriz] ||= []).push({ entradaId: f.entradaId, os: f.os, numero: f.amostra.numero, codigo: f.amostra.codigo, descricao: f.amostra.descricao });
    return m;
  }, [d]);

  const pagFila = usePagina(d?.fila, 24);
  const [importando, setImportando] = useState("");
  const vincular = async (simular) => {
    setVinculando(true);
    try {
      const { relatorio: r } = await vincularImportados(simular);
      const detalhe = [
        r.ambiguos ? `${r.ambiguos} com número repetido em duas entradas, sem vínculo${r.amostrasAmbiguas?.length ? ` (${r.amostrasAmbiguas.slice(0, 8).join(", ")}${r.amostrasAmbiguas.length > 8 ? "…" : ""})` : ""}` : "",
        r.semEntrada ? `${r.semEntrada} sem entrada correspondente${r.amostrasSemEntrada?.length ? ` (${r.amostrasSemEntrada.slice(0, 8).join(", ")}${r.amostrasSemEntrada.length > 8 ? "…" : ""})` : ""}` : "",
        r.encerrados ? `${r.encerrados} em caderno encerrado, não tocados` : "",
      ].filter(Boolean).join(" · ");
      setAviso({ tipo: "ok", texto: `${simular ? "Simulação (nada foi gravado)" : "Vínculo concluído"}: ${r.vinculados} lançamento(s) ${simular ? "seriam ligados" : "ligados"} à amostra da Entrada, ${r.jaVinculados} já estavam.${detalhe ? ` ${detalhe}.` : ""}` });
      if (!simular) carregar();
    } catch (e) { setAviso({ tipo: "erro", texto: e.message }); } finally { setVinculando(false); }
  };

  const importarPlanilhas = async (file) => {
    if (!file) return;
    setImportando("Lendo o arquivo…");
    try {
      const dados = JSON.parse(await file.text());
      const r = await importarCadernos(dados, (f, t) => setImportando(`Importando… parte ${f} de ${t}`));
      setAviso({ tipo: "ok", texto: `Importação concluída: ${r.lancamentos} lançamentos (${r.comOs} com OS das Entradas) e ${r.verificacoes} linhas de verificação. O que já existia não foi alterado.` });
      carregar();
    } catch (e) { setAviso({ tipo: "erro", texto: e.message || "Não foi possível ler o arquivo." }); } finally { setImportando(""); }
  };

  if (erro) return <ErroModulo mensagem={erro} aoTentar={carregar} />;
  if (!d) return <CarregandoModulo />;

  if (caderno) {
    const p = d.catalogo.find((x) => x.id === caderno.parametro);
    return <CadernoParametro key={`${caderno.parametro}-${ano}`} parametro={caderno.parametro} ano={ano} amostras={amostrasDaMatriz[p.matriz] || []} prefill={caderno.prefill}
      voltar={() => { setCaderno(null); carregar(); }} aoMudar={carregar} />;
  }

  const lancar = (f, parametro, nomeFicha) => setCaderno({ parametro, prefill: { entradaId: f.entradaId, os: f.os, amostra: f.amostra.numero, codigoAmostra: f.amostra.codigo, parametroFicha: nomeFicha || "" } });
  const pend = Object.values(d.resumo).reduce((s, r) => s + r.pendentes, 0);
  const inaceitaveis = d.verificacoes.filter((v) => v.parecer === "INACEITÁVEL").length;
  const emAlerta = d.verificacoes.filter((v) => v.alerta).length;
  const doMatriz = d.catalogo.filter((p) => p.matriz === matriz);
  const ABAS = [
    { valor: "fila", rotulo: `Amostras a analisar (${d.fila.length})` },
    { valor: "cadernos", rotulo: "Cadernos" },
    { valor: "verificacoes", rotulo: `Verificações${inaceitaveis ? ` (${inaceitaveis} inaceitável)` : ""}` },
    { valor: "cqa", rotulo: "CQA" },
    { valor: "parametros", rotulo: "Parâmetros" },
    ...(d.sou.aprovador || d.sou.qualidade ? [{ valor: "rastreabilidade", rotulo: "Rastreabilidade" }] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Segmented opcoes={ABAS} valor={aba} onChange={setAba} />
        <div className="flex flex-wrap items-end gap-2">
          <label className="block"><span className="label">Ano</span>
            <select className="input h-10 py-1.5" value={ano} onChange={(e) => { setD(null); setAno(Number(e.target.value)); }}>
              {[d.anoAtual + 1, d.anoAtual, d.anoAtual - 1].map((a) => <option key={a} value={a}>{a}</option>)}
            </select></label>
          {d.sou.qualidade && <button type="button" className="btn-outline inline-flex items-center gap-1.5" onClick={() => setVirada(true)}><CalendarPlus size={15} aria-hidden="true" />Abrir cadernos {d.anoAtual + 1}</button>}
          {d.sou.direcao && <button type="button" className="btn-outline inline-flex items-center gap-1.5" onClick={() => setPapeis(true)}><Users size={15} aria-hidden="true" />Papéis</button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        {pend > 0 && <span className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900"><b>{pend}</b> lançamento(s) aguardando aprovação</span>}
        {inaceitaveis > 0 && <span className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-red-800"><b>{inaceitaveis}</b> duplicata(s) inaceitável(is)</span>}
        {emAlerta > 0 && <span className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900"><b>{emAlerta}</b> duplicata(s) em alerta (≥ 80% do limite)</span>}
        {d.somenteLeitura && <span className="rounded-xl border bg-slate-50 px-3 py-2 text-slate-600">Cadernos {ano} encerrados: só consulta.</span>}
        {!d.sou.analista && !d.sou.aprovador && <span className="rounded-xl border bg-slate-50 px-3 py-2 text-slate-600">Você consulta. Para lançar, a direção marca você como analista em Papéis.</span>}
      </div>

      {aba === "fila" && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="flex-1 text-sm text-slate-600">Amostras recebidas nas Entradas que ainda têm ensaio de micro para lançar. Os ensaios vêm da Ficha de Coleta (só os internos). Amostra sem ficha: escolha o caderno. Amostra sem ficha que já tem lançamento sai da fila.</p>
            <button type="button" className="btn-outline whitespace-nowrap text-xs" aria-pressed={verLancadas} onClick={() => setVerLancadas((x) => !x)}>
              {verLancadas ? "esconder as já lançadas" : "ver as já lançadas"}
            </button>
          </div>
          {!d.fila.length && <Empty>Nenhuma amostra esperando lançamento{d.somenteLeitura ? " (cadernos encerrados)" : ""}.</Empty>}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {pagFila.itens.map((f) => (
              <article key={`${f.entradaId}-${f.amostra.numero}`} className="card space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div><p className="font-semibold text-slate-900">{f.amostra.numero} <span className="text-xs font-normal text-slate-400">{f.amostra.codigo}</span></p>
                    <p className="text-xs text-slate-500">{f.os} · {nomeMatriz(f.matriz)}{f.amostra.descricao ? ` · ${f.amostra.descricao}` : ""} · recebida {dataHora(f.recebidoEm)}</p></div>
                  <FlaskConical size={16} className="shrink-0 text-violet-600" aria-hidden="true" />
                </div>
                {f.semParametros ? (
                  <>
                    {!!f.cadernosLancados?.length && (
                      <p className="rounded-lg bg-teal-50 p-2 text-xs text-teal-900">Já lançado: {f.cadernosLancados.map((id) => d.catalogo.find((p) => p.id === id)?.nome || id).join(" · ")}</p>
                    )}
                    <button type="button" className="btn-outline w-full text-xs" disabled={d.somenteLeitura} onClick={() => setEscolher(f)}>Sem ficha: escolher o caderno</button>
                  </>
                ) : (
                  <ul className="space-y-2">
                    {f.pendentes.map((x) => (
                      <li key={x.nome} className="rounded-lg bg-slate-50 p-2 text-xs">
                        <p className="font-semibold text-slate-700">{x.nome}</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {x.cadernos.map((p) => <button key={p.id} type="button" className="btn-outline px-2 py-1 text-xs" disabled={d.somenteLeitura} onClick={() => lancar(f, p.id, x.nome)}>Lançar · {CURTO[p.familia]}{x.cadernos.length > 1 ? ` (${p.nome})` : ""}</button>)}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
          {pagFila.total > pagFila.porPagina && <div className="rounded-xl border bg-white"><Paginacao total={pagFila.total} pagina={pagFila.pagina} setPagina={pagFila.setPagina} porPagina={pagFila.porPagina} /></div>}
        </section>
      )}

      {aba === "cadernos" && (
        <section className="space-y-3">
          {d.sou.direcao && !Object.values(d.resumo).some((r) => r.total) && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-600">
              <span className="flex-1">Direção: importe os lançamentos de 2026 das planilhas CA-MB com o arquivo <b>importacao-cadernos-2026.json</b>. O resultado gravado é o que a planilha calculou; onde o cálculo do sistema diverge, o lançamento entra com a pendência registrada.</span>
              {importando ? <span className="font-semibold text-teal-800">{importando}</span> : (
                <label className="btn-outline inline-flex h-9 cursor-pointer items-center gap-1.5"><Upload size={14} aria-hidden="true" />Importar cadernos 2026
                  <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => importarPlanilhas(e.target.files?.[0])} />
                </label>
              )}
            </div>
          )}
          {d.sou.direcao && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-slate-300 p-3 text-xs text-slate-600">
              <span className="flex-1">Vincula os lançamentos importados de 2026 às amostras das Entradas, pelo número da amostra. Pode rodar quantas vezes quiser: só preenche o que está vazio. Número que aparece em duas entradas não é vinculado. Caderno encerrado não é tocado. Use Simular para ver os números antes de gravar.</span>
              <button type="button" className="btn-outline inline-flex h-9 items-center gap-1.5" disabled={vinculando} onClick={() => vincular(true)}>Simular</button>
              <button type="button" className="btn-outline inline-flex h-9 items-center gap-1.5" disabled={vinculando} onClick={() => vincular(false)}><Link2 size={14} aria-hidden="true" />{vinculando ? "Vinculando…" : "Vincular importados"}</button>
            </div>
          )}
          <Segmented opcoes={MATRIZES.map((m) => ({ valor: m.id, rotulo: `${m.nome} · ${d.catalogo.filter((p) => p.matriz === m.id).length}` }))} valor={matriz} onChange={setMatriz} />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {doMatriz.map((p) => {
              const r = d.resumo[p.id] || { total: 0, pendentes: 0 };
              return (
                <button key={p.id} type="button" onClick={() => setCaderno({ parametro: p.id })} className="card card-hover flex flex-col gap-2 p-4 text-left">
                  <span className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug text-slate-900">{p.nome}</span>
                    <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600" title={FAMILIAS[p.familia]}>{CURTO[p.familia]}</span></span>
                  <span className="text-sm text-slate-600"><b className="text-lg text-slate-900">{r.total}</b> lançamento(s) em {ano}</span>
                  <span className="text-xs">{r.pendentes ? <span className="text-amber-700">{r.pendentes} aguardando aprovação</span> : <span className="text-slate-400">nada pendente</span>}</span>
                  <span className="mt-auto inline-flex items-center gap-1 text-xs font-semibold text-brand"><BookOpen size={13} aria-hidden="true" />Abrir caderno</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {aba === "verificacoes" && <Verificacoes ano={ano} />}
      {aba === "rastreabilidade" && <Rastreabilidade />}
      {aba === "cqa" && <Cqa />}
      {aba === "parametros" && <Parametros />}

      {escolher && (
        <Modal titulo={`Amostra ${escolher.amostra.numero}: em qual caderno?`} aberto aoFechar={() => setEscolher(null)} largura="max-w-lg">
          <div className="grid gap-2">
            {d.catalogo.filter((p) => p.matriz === escolher.matriz).map((p) => (
              <button key={p.id} type="button" className="btn-outline justify-between text-left text-sm" onClick={() => { const f = escolher; setEscolher(null); lancar(f, p.id, ""); }}>{p.nome}<span className="text-xs text-slate-400">{CURTO[p.familia]}</span></button>
            ))}
          </div>
        </Modal>
      )}
      {virada && (
        <Modal titulo={`Tem certeza que deseja abrir os cadernos ${d.anoAtual + 1}?`} aberto aoFechar={() => setVirada(false)} largura="max-w-lg">
          <div className="space-y-3 text-sm">
            <p>Cria um caderno vazio para cada parâmetro de cada matriz ({d.catalogo.length} no total: {MATRIZES.map((m) => `${m.nome} ${d.catalogo.filter((p) => p.matriz === m.id).length}`).join(", ")}), com a versão vigente em 01/01/{d.anoAtual + 1}.</p>
            <p className="text-slate-500">Os cadernos {d.anoAtual} passam a só leitura em 01/01/{d.anoAtual + 1}. Parâmetro com versão em rascunho é avisado.</p>
            <div className="flex justify-end gap-2 border-t pt-3">
              <button type="button" className="btn-outline" onClick={() => setVirada(false)}>Voltar</button>
              <button type="button" className="btn-primary" onClick={async () => {
                try { const r = await abrirAno(d.anoAtual + 1); setAviso({ tipo: "ok", texto: `Cadernos ${r.ano}: ${r.criados} abertos${r.jaExistiam ? `, ${r.jaExistiam} já existiam` : ""}${r.comVersaoPendente.length ? `. Com versão em rascunho: ${r.comVersaoPendente.length}` : ""}.` }); }
                catch (e) { setAviso({ tipo: "erro", texto: e.message }); }
                setVirada(false);
              }}>Sim, abrir cadernos {d.anoAtual + 1}</button>
            </div>
          </div>
        </Modal>
      )}
      {papeis && <Papeis aoFechar={() => setPapeis(false)} aoSalvo={() => { setPapeis(false); setAviso({ tipo: "ok", texto: "Papéis gravados." }); carregar(); }} />}
      <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
    </div>
  );
}
