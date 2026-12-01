// Ponto → Horas extras a pagar: a folha para imprimir/PDF.
// A4 deitada (horizontal) e com a logo da MinasLab, a pedido da Ana (01/12/2026).
// Mesmo modelo da lista de compras (listaCompras.js): janela própria, só a folha.
import logo from "../../assets/logo-minaslab.webp";
import { esc } from "./formularioQualidade.js";
import { moedaCheia } from "../format.js";

const hhmm = (min) => {
  const n = Math.round(Number(min) || 0);
  const a = Math.abs(n);
  return `${n < 0 ? "−" : ""}${Math.floor(a / 60)}h${String(a % 60).padStart(2, "0")}`;
};

export function htmlHorasExtras({ linhas = [], totais, mes, divisor = 220, impressoPor }) {
  const agora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const logoUrl = new URL(logo, window.location.href).href;
  const titulo = `Horas extras a pagar — ${mes}`;
  const corpo = linhas.map((l) => `<tr>
    <td><b>${esc(l.nome)}</b></td>
    <td>${esc(l.vinculo)}</td>
    <td class="n">${l.semSalario ? "sem salário na ficha" : esc(moedaCheia(l.salario))}</td>
    <td class="n">${l.valorHora === null ? "—" : esc(moedaCheia(l.valorHora))}</td>
    <td class="n">${l.valorHoraExtra === null ? "—" : esc(moedaCheia(l.valorHoraExtra))}</td>
    <td class="n">${esc(hhmm(l.saldoMin))}${l.saldoMin < 0 ? `<div class="det">deve horas</div>` : ""}</td>
    <td class="n forte">${l.valor === null ? "—" : esc(moedaCheia(l.valor))}</td>
  </tr>`).join("");
  const rodape = `MinasLab · ${titulo} · impresso em ${agora}${impressoPor ? ` por ${impressoPor}` : ""}`.replace(/"/g, "'");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>
@page { size: A4 landscape; margin: 10mm 10mm 14mm;
  @bottom-left { content: "${esc(rodape)}"; font: 8pt Arial, sans-serif; color: #444; }
  @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt Arial, sans-serif; color: #444; } }
* { box-sizing: border-box; }
body { margin: 0; font: 9.5pt/1.3 Arial, Helvetica, sans-serif; color: #000; }
.topo { display: flex; align-items: center; gap: 16px; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 10px; }
.topo img { height: 44px; }
.topo h1 { margin: 0; font-size: 15pt; }
.topo p { margin: 2px 0 0; font-size: 9pt; color: #333; }
.topo .dir { margin-left: auto; text-align: right; font-size: 8.5pt; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid #000; padding: 4px 6px; vertical-align: top; }
th { background: #e8e8e8; font-size: 8.5pt; text-align: left; }
th.n, td.n { text-align: right; white-space: nowrap; }
thead { display: table-header-group; }
tr { page-break-inside: avoid; }
tfoot td { font-weight: bold; background: #f2f2f2; }
.forte { font-weight: bold; }
.det { font-size: 8pt; color: #333; }
.nota { margin-top: 8px; font-size: 8.5pt; color: #333; }
@media screen { body { max-width: 277mm; margin: 10mm auto; } .barra { position: sticky; top: 0; background: #fff; padding: 8px 0; text-align: right; } .barra button { font: 10pt Arial; padding: 6px 14px; } }
@media print { .barra { display: none; } }
</style></head><body>
<div class="barra"><button onclick="window.print()">Imprimir</button></div>
<div class="topo"><img src="${esc(logoUrl)}" alt="MinasLab"><div><h1>Horas extras a pagar</h1><p>Saldo do banco de horas no fim de ${esc(mes)}</p></div>
<div class="dir">${totais.pessoas} ${totais.pessoas === 1 ? "colaborador" : "colaboradores"}<br>emitida em ${esc(agora)}</div></div>
<table>
<thead><tr><th>Colaborador</th><th>Vínculo</th><th class="n">Salário</th><th class="n">Valor-hora</th><th class="n">Hora extra (+50%)</th><th class="n">Saldo do banco</th><th class="n">Valor a pagar</th></tr></thead>
<tbody>${corpo || `<tr><td colspan="7">Nenhum colaborador.</td></tr>`}</tbody>
<tfoot><tr><td colspan="5">Total (${totais.aPagar} ${totais.aPagar === 1 ? "pessoa" : "pessoas"} com saldo positivo)</td><td class="n">${esc(hhmm(totais.minutos))}</td><td class="n">${esc(moedaCheia(totais.valor))}</td></tr></tfoot>
</table>
<p class="nota">Conta: saldo do banco × (salário ÷ ${divisor}) × 1,5. Saldo negativo não gera valor.${totais.semSalario ? ` ${totais.semSalario} sem salário na ficha, fora do total.` : ""}</p>
</body></html>`;
}

export function imprimirHorasExtras(args) {
  const w = window.open("", "_blank");
  if (!w) throw new Error("O navegador bloqueou a janela de impressão. Libere pop-ups para o painel.");
  w.document.open(); w.document.write(htmlHorasExtras(args)); w.document.close();
  w.addEventListener("load", () => { try { w.focus(); w.print(); } catch { /* o botão Imprimir continua na página */ } });
}
