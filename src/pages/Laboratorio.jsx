// LABORATÓRIO DE ANÁLISES AMBIENTAIS.
// O módulo cresce por seções (botões no topo). "Início" resume o que pede
// atenção e leva a cada área; "Entradas de amostras" substitui a planilha
// PROTOCOLO DE ENTRADAS DE AMOSTRAS; Microbiologia substitui as planilhas de
// carta controle (CA-MB); Físico-Químico está reservada (AreaEmBreve).
// Seções novas entram em SECOES e ganham o seu componente em
// components/laboratorio/.

import { useSearchParams } from "react-router-dom";
import { PageTitle, Segmented } from "../components/ui.jsx";
import { getSessao } from "../lib/sessao.js";
import { secoesLiberadas } from "../lib/laboratorioAcesso.js";
import EntradasAmostras from "../components/laboratorio/EntradasAmostras.jsx";
import InicioLaboratorio from "../components/laboratorio/InicioLaboratorio.jsx";
import AreaEmBreve from "../components/laboratorio/AreaEmBreve.jsx";
import QualidadeLaboratorio from "../components/laboratorio/QualidadeLaboratorio.jsx";
import Microbiologia from "../components/laboratorio/microbiologia/Microbiologia.jsx";

const SECOES = [
  { valor: "inicio", rotulo: "Início", descricao: "O que pede atenção hoje e as áreas do laboratório." },
  { valor: "entradas", rotulo: "Entradas de amostras", descricao: "Protocolo de recebimento, análise, liberação e descarte das amostras." },
  { valor: "qualidade", rotulo: "Qualidade", descricao: "Gestão da qualidade: pesquisa de satisfação, documentos e POPs, equipamentos, não conformidades, auditorias e indicadores." },
  { valor: "microbiologia", rotulo: "Microbiologia", descricao: "Cadernos de análise (carta controle): amostras a analisar, lançamento com conferência, aprovação e duplicatas." },
  { valor: "fisicoquimico", rotulo: "Físico-Químico", descricao: "Análises físico-químicas (em desenvolvimento)." },
];

export default function Laboratorio() {
  const [params, setParams] = useSearchParams();
  const liberadas = secoesLiberadas(getSessao(), SECOES);
  if (!liberadas.length) return <p className="rounded-2xl border bg-white p-8 text-center text-slate-500">Seu acesso ainda não inclui nenhuma área do Laboratório. Peça à direção.</p>;
  const secao = liberadas.find((s) => s.valor === params.get("secao")) || liberadas[0];
  const ir = (valor, aba) => {
    const p = new URLSearchParams(params);
    p.set("secao", valor);
    if (aba) p.set("aba", aba); else p.delete("aba");
    setParams(p);
  };
  return (
    <div className="space-y-4">
      <PageTitle titulo="Laboratório" descricao={secao.descricao} />
      <Segmented opcoes={liberadas} valor={secao.valor} onChange={(v) => ir(v)} className="w-full sm:w-fit" />
      {secao.valor === "inicio" && <InicioLaboratorio irPara={ir} />}
      {secao.valor === "entradas" && <EntradasAmostras key={params.get("aba") || ""} abaInicial={params.get("aba")} />}
      {secao.valor === "qualidade" && <QualidadeLaboratorio key={params.get("aba") || ""} aba={params.get("aba")} ir={ir} />}
      {secao.valor === "microbiologia" && <Microbiologia />}
      {secao.valor === "fisicoquimico" && <AreaEmBreve area={secao.valor} voltar={() => ir("inicio")} />}
    </div>
  );
}
