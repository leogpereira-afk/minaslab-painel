// Regras da aba Movimentações do RH (Ana, 01/12/2026).
// Spec: docs/superpowers/specs/2026-12-01-rh-movimentacoes-design.md
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  TIPOS_MOV, ETAPAS_MOV, acoesDaEtapa, prontaParaAplicar, planoAplicacao,
  validarMovimentacao, feriasComoRegistros, contagensMov, textoDePara, criarTravaIds,
} from "./movimentacoes.js";

const HOJE = "2026-12-01";

describe("vocabulário", () => {
  it("tem os 7 tipos e as 5 etapas do spec", () => {
    assert.deepEqual(Object.keys(TIPOS_MOV), ["ferias", "rescisao", "funcao", "setor", "salario", "afastamento", "outro"]);
    assert.equal(TIPOS_MOV.funcao.rotulo, "Troca de função");
    assert.equal(TIPOS_MOV.funcao.campoFicha, "cargo");
    assert.deepEqual(Object.keys(ETAPAS_MOV), ["solicitada", "para_assinar", "assinada", "concluida", "cancelada"]);
    assert.equal(ETAPAS_MOV.para_assinar.rotulo, "Para assinar");
    assert.equal(ETAPAS_MOV.concluida.final, true);
    assert.equal(ETAPAS_MOV.assinada.final, false);
  });
});

describe("acoesDaEtapa", () => {
  it("solicitada: pode ir para assinar, cancelar e editar", () => {
    const a = acoesDaEtapa({ etapa: "solicitada", vale: HOJE }, HOJE);
    for (const x of ["para_assinar", "cancelar", "editar"]) assert.ok(a.includes(x), x);
    assert.ok(!a.includes("aplicar"));
  });
  it("para assinar: pode assinar, cancelar e editar", () => {
    const a = acoesDaEtapa({ etapa: "para_assinar", vale: HOJE }, HOJE);
    for (const x of ["assinada", "cancelar", "editar"]) assert.ok(a.includes(x), x);
  });
  it("assinada com data futura: só cancelar", () => {
    assert.deepEqual(acoesDaEtapa({ etapa: "assinada", vale: "2026-12-15" }, HOJE), ["cancelar"]);
  });
  it("assinada com data chegada: aplicar", () => {
    assert.ok(acoesDaEtapa({ etapa: "assinada", vale: HOJE }, HOJE).includes("aplicar"));
  });
  it("concluída e cancelada não têm ação", () => {
    assert.deepEqual(acoesDaEtapa({ etapa: "concluida", vale: HOJE }, HOJE), []);
    assert.deepEqual(acoesDaEtapa({ etapa: "cancelada", vale: HOJE }, HOJE), []);
  });
});

describe("prontaParaAplicar", () => {
  it("assinada e a data chegou", () => assert.equal(prontaParaAplicar({ etapa: "assinada", vale: HOJE }, HOJE), true));
  it("data futura não", () => assert.equal(prontaParaAplicar({ etapa: "assinada", vale: "2026-12-02" }, HOJE), false));
  it("já aplicada não", () => assert.equal(prontaParaAplicar({ etapa: "assinada", vale: HOJE, aplicadaEm: "x" }, HOJE), false));
  it("outra etapa não", () => assert.equal(prontaParaAplicar({ etapa: "para_assinar", vale: HOJE }, HOJE), false));
});

describe("planoAplicacao", () => {
  const ctx = { ferias: [], historico: [] };
  const funcao = { tipo: "funcao", valorDe: "Auxiliar", dados: { cargo: "Analista" } };

  it("troca de função grava o cargo novo na ficha", () => {
    const p = planoAplicacao(funcao, { id: "p1", cargo: "Auxiliar" }, ctx);
    assert.equal(p.acao, "ficha");
    assert.equal(p.campo, "cargo");
    assert.equal(p.para, "Analista");
    assert.equal(p.divergente, false);
  });
  it("ficha já com o cargo novo: nada a aplicar", () => {
    const p = planoAplicacao(funcao, { id: "p1", cargo: "Analista" }, ctx);
    assert.equal(p.acao, "nada");
    assert.ok(p.motivo);
  });
  it("ficha mudou para outro valor desde o pedido: divergente", () => {
    const p = planoAplicacao(funcao, { id: "p1", cargo: "Técnico" }, ctx);
    assert.equal(p.acao, "ficha");
    assert.equal(p.divergente, true);
    assert.equal(p.atual, "Técnico");
    assert.equal(p.de, "Auxiliar");
  });
  it("salário compara como número", () => {
    const p = planoAplicacao({ tipo: "salario", valorDe: "2000", dados: { salario: "2.500,00" } }, { id: "p1", salario: 2500 }, ctx);
    assert.equal(p.acao, "nada");
  });
  it("salário novo vira número", () => {
    const p = planoAplicacao({ tipo: "salario", valorDe: "2000", dados: { salario: "2.500,00" } }, { id: "p1", salario: 2000 }, ctx);
    assert.equal(p.acao, "ficha");
    assert.equal(p.para, 2500);
  });
  it("rescisão de pessoa já desligada: nada", () => {
    const p = planoAplicacao({ tipo: "rescisao", dados: {} }, { id: "p1", ativo: false }, ctx);
    assert.equal(p.acao, "nada");
  });
  it("rescisão de pessoa ativa: desligar", () => {
    assert.equal(planoAplicacao({ tipo: "rescisao", dados: {} }, { id: "p1" }, ctx).acao, "desligar");
  });
  it("férias que já existem com as mesmas datas: ligar", () => {
    const ferias = [{ id: "f9", pessoaId: "p1", inicio: "2027-01-05", retorno: "2027-01-25", status: "marcada" }];
    const p = planoAplicacao({ tipo: "ferias", dados: { inicio: "2027-01-05", retorno: "2027-01-25" } }, { id: "p1" }, { ferias, historico: [] });
    assert.equal(p.acao, "ligarFerias");
    assert.equal(p.feriasId, "f9");
  });
  it("férias canceladas com as mesmas datas não contam: cria", () => {
    const ferias = [{ id: "f9", pessoaId: "p1", inicio: "2027-01-05", retorno: "2027-01-25", status: "cancelada" }];
    const p = planoAplicacao({ tipo: "ferias", dados: { inicio: "2027-01-05", retorno: "2027-01-25" } }, { id: "p1" }, { ferias, historico: [] });
    assert.equal(p.acao, "ferias");
  });
  it("afastamento e outro vão para o histórico", () => {
    assert.equal(planoAplicacao({ tipo: "afastamento", dados: {} }, { id: "p1" }, ctx).acao, "historico");
    assert.equal(planoAplicacao({ tipo: "outro", dados: {} }, { id: "p1" }, ctx).acao, "historico");
  });
});

describe("validarMovimentacao", () => {
  const erros = (m) => validarMovimentacao(m).filter((a) => a.nivel === "erro");
  it("sem data em que vale é erro", () => {
    assert.ok(erros({ pessoaId: "p1", tipo: "outro", vale: "", dados: { descricao: "x" } }).length);
  });
  it("sem pessoa é erro", () => {
    assert.ok(erros({ pessoaId: "", tipo: "outro", vale: HOJE, dados: { descricao: "x" } }).length);
  });
  it("troca de função sem cargo novo é erro", () => {
    assert.ok(erros({ pessoaId: "p1", tipo: "funcao", vale: HOJE, dados: {} }).length);
  });
  it("férias sem início ou retorno é erro", () => {
    assert.ok(erros({ pessoaId: "p1", tipo: "ferias", vale: HOJE, dados: { inicio: "2027-01-05" } }).length);
  });
  it("ano com 5 dígitos é erro", () => {
    assert.ok(erros({ pessoaId: "p1", tipo: "outro", vale: "20266-12-01", dados: { descricao: "x" } }).length);
  });
  it("movimentação completa passa", () => {
    assert.deepEqual(erros({ pessoaId: "p1", tipo: "funcao", vale: HOJE, dados: { cargo: "Analista" } }), []);
  });
});

describe("feriasComoRegistros", () => {
  it("só férias em andamento da pessoa, ignorando a que está sendo editada", () => {
    const movs = [
      { id: "m1", pessoaId: "p1", tipo: "ferias", etapa: "solicitada", dados: { inicio: "2027-01-05", retorno: "2027-01-25" } },
      { id: "m2", pessoaId: "p1", tipo: "ferias", etapa: "concluida", dados: { inicio: "2026-07-01", retorno: "2026-07-21" } },
      { id: "m3", pessoaId: "p2", tipo: "ferias", etapa: "solicitada", dados: { inicio: "2027-01-05", retorno: "2027-01-25" } },
      { id: "m4", pessoaId: "p1", tipo: "funcao", etapa: "solicitada", dados: {} },
      { id: "m5", pessoaId: "p1", tipo: "ferias", etapa: "para_assinar", dados: { inicio: "2027-03-01", retorno: "2027-03-11" } },
    ];
    const r = feriasComoRegistros(movs, "p1", "m5");
    assert.deepEqual(r, [{ id: "mov:m1", inicio: "2027-01-05", retorno: "2027-01-25", status: "marcada" }]);
  });
});

describe("contagensMov", () => {
  it("conta os quatro cartões", () => {
    const movs = [
      { etapa: "assinada", vale: HOJE },
      { etapa: "assinada", vale: "2026-12-20" },
      { etapa: "solicitada", vale: HOJE },
      { etapa: "para_assinar", vale: HOJE },
      { etapa: "concluida", vale: HOJE, aplicadaEm: "2026-12-01T12:00:00Z" },
      { etapa: "concluida", vale: "2026-11-10", aplicadaEm: "2026-11-10T12:00:00Z" },
      { etapa: "cancelada", vale: HOJE },
    ];
    assert.deepEqual(contagensMov(movs, HOJE), { paraAplicar: 1, emAndamento: 4, paraAssinar: 1, concluidasNoMes: 1 });
  });
});

describe("textoDePara", () => {
  it("cargo", () => assert.equal(textoDePara({ tipo: "funcao", valorDe: "Auxiliar", dados: { cargo: "Analista" } }), "Auxiliar → Analista"));
  it("férias", () => assert.equal(textoDePara({ tipo: "ferias", dados: { inicio: "2027-01-05", retorno: "2027-01-25" } }), "05/01/2027 a 25/01/2027"));
  it("sem valor anterior", () => assert.equal(textoDePara({ tipo: "setor", valorDe: "", dados: { setor: "Coleta" } }), "→ Coleta"));
});

describe("revisão final", () => {
  it("férias que se sobrepõem a outras já lançadas: bloqueado ao aplicar", () => {
    const ferias = [{ id: "f1", pessoaId: "p1", inicio: "2027-01-10", retorno: "2027-01-20", status: "marcada" }];
    const p = planoAplicacao({ tipo: "ferias", dados: { inicio: "2027-01-05", retorno: "2027-01-25" } }, { id: "p1" }, { ferias, historico: [] });
    assert.equal(p.acao, "bloqueado");
    assert.match(p.motivo, /10\/01\/2027/);
  });
  it("férias de outra pessoa ou canceladas não bloqueiam", () => {
    const ferias = [
      { id: "f1", pessoaId: "p2", inicio: "2027-01-10", retorno: "2027-01-20", status: "marcada" },
      { id: "f2", pessoaId: "p1", inicio: "2027-01-10", retorno: "2027-01-20", status: "cancelada" },
    ];
    assert.equal(planoAplicacao({ tipo: "ferias", dados: { inicio: "2027-01-05", retorno: "2027-01-25" } }, { id: "p1" }, { ferias }).acao, "ferias");
  });
  it("trava por id: a segunda tentativa no mesmo id é recusada até soltar", () => {
    const t = criarTravaIds();
    assert.equal(t.pegar("m1"), true);
    assert.equal(t.pegar("m1"), false);
    assert.equal(t.pegar("m2"), true);
    t.soltar("m1");
    assert.equal(t.pegar("m1"), true);
  });
});
