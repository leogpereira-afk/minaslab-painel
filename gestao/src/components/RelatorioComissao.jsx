// Relatório de comissão para entregar ao colaborador (A4, com a logo).
// Mostra só o que conta para a comissão: o valor de cada OS considerado até
// o limite da proposta. OS (ou parte dela) acima do valor da proposta não
// aparece — a regra é uma comissão por proposta, até o valor negociado.
import { useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "./ui.jsx";
import { brl, dataCurta, hojeBR, nomeProprio } from "../lib/format.js";
import { centavos } from "../lib/comissoes.js";
import logoMinasLab from "../assets/logo-minaslab.webp";

const PAGINA_A4 = "@media print { @page { size: A4 portrait; margin: 14mm 14mm 16mm; @bottom-right { content: 'Página ' counter(page) ' de ' counter(pages); font: 9px Inter, sans-serif; color: #64748b; } } }";
const R = { textAlign: "right" };

/** Linhas do relatório: só o que conta para a comissão (sem excedente). */
export function linhasRelatorio(ex, { soAPagar = false } = {}) {
  return ex.linhas
    .filter((l) => !l.quitada && !l.encerrada && (soAPagar ? l.aPagar > 0 : l.gerada > 0 || l.previsao > 0 || l.pago > 0))
    .map((l) => {
      const pct = l.os.find((o) => o.pct)?.pct || 1;
      const os = l.os.filter((o) => !o.cancelada && (o.baseComissao || 0) > 0.005).map((o) => ({
        os: o.os, dataOs: o.dataOs, nf: o.nf, emissao: o.emissao, faturada: o.faturada, valor: o.baseComissao, comissao: o.faturada ? o.comissao : o.prevista,
      }));
      return {
        numero: l.numero, cliente: l.cliente, valorProposta: l.valorProposta, pct,
        maximo: l.valorProposta > 0 ? centavos((l.valorProposta * pct) / 100) : null,
        considerado: centavos(os.reduce((s, o) => s + o.valor, 0)),
        liberada: l.gerada, pago: Math.min(l.pago, l.gerada), aPagar: l.aPagar, previsao: l.previsao, os,
      };
    })
    .sort((a, b) => b.aPagar - a.aPagar || String(a.numero).localeCompare(String(b.numero)));
}

function Documento({ nome, linhas, comOS, hoje }) {
  const soma = (k) => centavos(linhas.reduce((s, l) => s + l[k], 0));
  return (
    <div className="doc-cargo doc-comissao">
      <div className="doc-topo"><img src={logoMinasLab} alt="MinasLab" className="doc-logo" /><span><b>Comissão</b> · posição em {dataCurta(hoje)}</span></div>
      <h2 className="doc-titulo">Relatório de comissão · {nome}</h2>
      <p className="peq" style={{ margin: "4px 0 10px" }}>
        A comissão é de 1% por proposta aprovada, paga <b>uma única vez</b>, até o valor negociado na proposta. Ela é liberada conforme cada OS da proposta é
        faturada (nota fiscal emitida). OS sem nota aparecem como previstas e entram no fechamento do mês em que a nota for emitida.
      </p>
      <table className="doc-tab"><tbody>
        <tr><th>Liberada para pagar</th><td><b>{brl(soma("aPagar"))}</b></td></tr>
        <tr><th>Prevista (aguardando nota)</th><td>{brl(soma("previsao"))}</td></tr>
        <tr><th>Já paga</th><td>{brl(soma("pago"))}</td></tr>
        <tr><th>Propostas</th><td>{linhas.length}</td></tr>
      </tbody></table>
      <h3 className="doc-sec">Comissão por proposta</h3>
      <table className="doc-tab doc-tab-num">
        <thead><tr><th>Proposta</th><th style={R}>Valor da proposta</th><th style={R}>Comissão máxima</th><th style={R}>OS consideradas</th><th style={R}>Liberada</th><th style={R}>Já paga</th><th style={R}>A pagar</th><th style={R}>Prevista</th></tr></thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.numero}>
              <td><b>{l.numero}</b><div className="suave">{l.cliente}</div></td>
              <td style={R}>{l.valorProposta > 0 ? brl(l.valorProposta) : "—"}</td>
              <td style={R}>{l.maximo != null ? brl(l.maximo) : "—"}</td>
              <td style={R}>{brl(l.considerado)}</td>
              <td style={R}>{brl(l.liberada)}</td>
              <td style={R}>{brl(l.pago)}</td>
              <td style={R}><b>{brl(l.aPagar)}</b></td>
              <td style={R}>{l.previsao > 0 ? brl(l.previsao) : "—"}</td>
            </tr>
          ))}
          <tr><th>Total</th><th style={R}>{brl(soma("valorProposta"))}</th><th style={R}>{brl(centavos(linhas.reduce((s, l) => s + (l.maximo || 0), 0)))}</th><th style={R}>{brl(soma("considerado"))}</th><th style={R}>{brl(soma("liberada"))}</th><th style={R}>{brl(soma("pago"))}</th><th style={R}>{brl(soma("aPagar"))}</th><th style={R}>{brl(soma("previsao"))}</th></tr>
        </tbody>
      </table>
      {comOS && <>
        <h3 className="doc-sec">OS de cada proposta</h3>
        {linhas.map((l) => (
          <div key={l.numero} className="doc-bloco">
            <h4>{l.numero} · {l.cliente}{l.valorProposta > 0 ? ` · proposta de ${brl(l.valorProposta)}` : ""}</h4>
            <table className="doc-tab doc-tab-num">
              <thead><tr><th>OS</th><th>Gerada em</th><th>Nota fiscal</th><th style={R}>Valor considerado</th><th style={R}>Comissão</th></tr></thead>
              <tbody>
                {l.os.map((o) => (
                  <tr key={o.os}><td>{o.os}</td><td>{dataCurta(o.dataOs)}</td><td>{o.faturada ? `${o.nf ? `NF ${o.nf} · ` : ""}${dataCurta(o.emissao)}` : "aguardando nota"}</td><td style={R}>{brl(o.valor)}</td><td style={R}>{o.faturada ? brl(o.comissao) : `${brl(o.comissao)} prevista`}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </>}
      <div className="doc-assin"><span>Colaborador(a): ______________________________</span><span>Gestão: ______________________________</span><span>Data: ____/____/______</span></div>
    </div>
  );
}

export default function RelatorioComissao({ c, ex, aoFechar }) {
  const [soAPagar, setSoAPagar] = useState(false);
  const [comOS, setComOS] = useState(true);
  const hoje = hojeBR();
  const nome = (() => { const p = nomeProprio(c.nome).split(" ").filter(Boolean); return p.length > 1 ? `${p[0]} ${p.at(-1)}` : p[0] || ""; })();
  const linhas = linhasRelatorio(ex, { soAPagar });
  const imprimir = () => {
    const antes = document.title;
    document.title = `Comissão - ${nome} - ${hoje}`;
    const voltar = () => { document.title = antes; window.removeEventListener("afterprint", voltar); };
    window.addEventListener("afterprint", voltar);
    window.print();
  };
  const doc = <Documento nome={nome} linhas={linhas} comOS={comOS} hoje={hoje} />;
  return (
    <Modal titulo="Relatório para o colaborador" aoFechar={aoFechar} largo>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <div className="peq" style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={soAPagar} onChange={(e) => setSoAPagar(e.target.checked)} /> Só propostas com valor a pagar</label>
          <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={comOS} onChange={(e) => setComOS(e.target.checked)} /> Mostrar as OS de cada proposta</label>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn claro" onClick={aoFechar}>Fechar</button>
          <button type="button" className="btn" onClick={imprimir}>Imprimir / salvar PDF</button>
        </div>
      </div>
      <p className="suave peq" style={{ margin: "0 0 12px" }}>OS acima do valor da proposta não aparecem: entra só o valor que conta para a comissão.</p>
      {linhas.length ? doc : <div className="vazio">Nenhuma proposta com comissão para mostrar.</div>}
      {createPortal(<><style>{PAGINA_A4}</style><div className="impressao cert-avulso doc-avulso" aria-hidden="true">{doc}</div></>, document.body)}
    </Modal>
  );
}
