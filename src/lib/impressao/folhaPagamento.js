// RH → Folha de pagamento: o relatório do mês para imprimir/PDF.
// A4 horizontal e com a logo da MinasLab, no mesmo modelo de Horas extras a pagar
// (Ana, 01/12/2026). Colunas pedidas: colaborador, salário, vínculo, banco de horas,
// extras, total MinasLab, pagar M Lab, total e com encargos.
import logo from "../../assets/logo-minaslab.webp";
import { esc } from "./formularioQualidade.js";

const n2 = (v) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const horas = (min) => {
  if (min === null || min === undefined) return "—";
  const a = Math.abs(Math.round(min));
  return `${min < 0 ? "−" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}h${String(a % 60).padStart(2, "0")}`;
};

export function htmlFolhaPagamento({ linhas = [], totais, mes, impressoPor, com13 = false }) {
  const agora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const logoUrl = new URL(logo, window.location.href).href;
  const titulo = `Folha de pagamento — ${mes}`;
  const corpo = linhas.map((l) => `<tr>
    <td><b>${esc(l.nome)}</b></td>
    <td class="n">${esc(n2(l.salario))}</td>
    <td>${esc(l.vinculo)}</td>
    <td class="n">${esc(horas(l.bancoMin))}</td>
    <td class="n">${esc(n2(l.extras))}</td>
    <td class="n">${esc(n2(l.totalMinasLab))}</td>
    <td class="n">${esc(n2(l.pagarMLab))}</td>
    <td class="n forte">${esc(n2(l.total))}</td>
    <td class="n">${esc(n2(l.comEncargos))}${l.vinculo === "CLT" && l.semEncargos ? `<div class="det">sem encargos</div>` : ""}</td>
    ${com13 ? `<td class="n">${l.decimoTerceiro === null || l.decimoTerceiro === undefined ? "—" : esc(n2(l.decimoTerceiro))}</td>` : ""}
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
<div class="topo"><img src="${esc(logoUrl)}" alt="MinasLab"><div><h1>Folha de pagamento</h1><p>${esc(mes)}</p></div>
<div class="dir">${totais.pessoas} ${totais.pessoas === 1 ? "colaborador" : "colaboradores"}<br>emitida em ${esc(agora)}</div></div>
<table>
<thead><tr><th>Colaborador</th><th class="n">Salário</th><th>Vínculo</th><th class="n">Banco de horas</th><th class="n">Extras</th><th class="n">Total MinasLab</th><th class="n">Pagar M Lab</th><th class="n">Total</th><th class="n">Com encargos</th>${com13 ? `<th class="n">13º (líquido)</th>` : ""}</tr></thead>
<tbody>${corpo || `<tr><td colspan="${com13 ? 10 : 9}">Nenhum colaborador.</td></tr>`}</tbody>
<tfoot><tr><td>Total da folha</td><td class="n">${esc(n2(totais.salario))}</td><td></td><td></td><td class="n">${esc(n2(totais.extras))}</td><td class="n">${esc(n2(totais.totalMinasLab))}</td><td class="n">${esc(n2(totais.pagarMLab))}</td><td class="n">${esc(n2(totais.total))}</td><td class="n">${esc(n2(totais.comEncargos))}</td>${com13 ? `<td class="n">${esc(n2(totais.decimoTerceiro))}</td>` : ""}</tr></tfoot>
</table>
<p class="nota">Valores em R$. Extras = hora extra + ajuda de custo + comissão + bônus + ajustes. Com encargos = só a folha, sem os extras (CLT: salário do mês × 1,7; contrato e pró-labore: o salário).${com13 ? " 13º = líquido do 13º salário, fora do Total." : ""}${totais.fora ? ` ${totais.fora} fora da folha do mês, não ${totais.fora === 1 ? "entra" : "entram"} nos totais.` : ""}</p>
</body></html>`;
}

export function imprimirFolhaPagamento(args) {
  const w = window.open("", "_blank");
  if (!w) throw new Error("O navegador bloqueou a janela de impressão. Libere pop-ups para o painel.");
  w.document.open(); w.document.write(htmlFolhaPagamento(args)); w.document.close();
  w.addEventListener("load", () => { try { w.focus(); w.print(); } catch { /* o botão Imprimir continua na página */ } });
}
