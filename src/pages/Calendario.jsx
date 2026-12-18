// Calendário — a agenda geral do painel, no desenho da Agenda da Impresilk:
// um mês só juntando o que cada módulo marcou (compromissos, sessões de
// licitação, manutenções e, para a direção, férias e vencimentos do RH).
// A pergunta que esta tela responde é "o que tem para os próximos dias?" sem
// abrir módulo por módulo — por isso cada evento é um link para a origem, e o
// "+ Novo" lança direto no dia escolhido, na coleção da tela DONA.
//
// O módulo "Coletas de campo" saiu do painel em 27/08/2026 (decisão do Léo).
// A coleção "coletas" NÃO foi apagada do banco — só sumiu da interface; o
// filtro salvo com a chave velha é ignorado ao ler (lerFiltros).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { clsx } from "clsx";
import {
  CalendarCheck, CalendarDays, CalendarRange, Gavel, Wrench, Palmtree,
  AlarmClock, AlertTriangle, Cake, CircleDot, Plus, Users, UserCheck,
} from "lucide-react";
import { listar, salvar } from "../services/dados.js";
import { getSessao, ehDirecao, podeEditar } from "../lib/sessao.js";
import { montarEventos } from "../lib/calendarioEventos.js";
import { escopoEquipe } from "../lib/rh/escopoEquipe.js";
import { compromissosVisiveis } from "../lib/compromissosVisiveis.js";
import { dataLonga, diasEntre, ymdLocal } from "../lib/format.js";
import { aniversariosDoAno } from "../lib/rh/aniversarios.js";
import {
  parseData, validarPeriodo, validarAgendamento, temErro,
  diasEntre as diasEntreDatas,
} from "../lib/rh/feriasAgenda.js";
import { anoRuim } from "../components/rh/uteis.js";
import {
  PageTitle, StatCard, SectionTitle, Card, Empty, CarregandoModulo, ErroModulo,
  Aviso, Modal, Segmented,
} from "../components/ui.jsx";
import CalendarioMes from "../components/CalendarioMes.jsx";
import FormEventoEquipe from "../components/agenda/FormEventoEquipe.jsx";
import DetalheEventoEquipe from "../components/agenda/DetalheEventoEquipe.jsx";
import SeletorPessoas from "../components/tarefas/SeletorPessoas.jsx";
import { agendaListar, agendaUsuarios } from "../services/agenda.js";
import { expandirEventos, foraNoDia, tipoDaAgenda } from "../lib/agendaEquipe.js";

// Cada origem com sua cor, seu ícone e sua porta: a bolinha do filtro, o ponto
// na grade e o ícone do painel "O dia" contam a mesma história.
const ORIGENS = {
  // Agenda da equipe (função ml-agenda): treinamentos, reuniões, eventos e férias/ausências de quem participa. Sem link: abre o detalhe aqui mesmo.
  equipe: { rotulo: "Agenda da equipe", cor: "brand", icone: Users, link: "" },
  empresa: { rotulo: "Aniversário de empresa", cor: "ok", icone: Cake, link: "/rh?aba=pessoas", soDirecao: true },
  compromissos: { rotulo: "Compromissos", cor: "brand", icone: CalendarCheck, link: "/compromissos" },
  licitacoes: { rotulo: "Licitações", cor: "warn", icone: Gavel, link: "/licitacoes" },
  manutencoes: { rotulo: "Manutenções", cor: "warn", icone: Wrench, link: "/manutencoes" },
  ferias: { rotulo: "Férias", cor: "neutral", icone: Palmtree, link: "/rh?aba=ferias", soDirecao: true },
  vencimentos: { rotulo: "Vencimentos", cor: "warn", icone: AlarmClock, link: "/rh?aba=vencimentos", soDirecao: true },
  /* SÓ A DIREÇÃO, e não por escolha desta tela: data de nascimento e admissão
     moram em rh_pessoas, e a porta de dados recusa rh_* para quem não é
     direção (ver ehColecaoRH no ml-sync). Esconder o filtro é conforto; quem
     barra de verdade é o servidor. */
  aniversarios: { rotulo: "Aniversários pessoais", cor: "ok", icone: Cake, link: "/rh?aba=pessoas", soDirecao: true },
};

// As mesmas cores dos pontos do CalendarioMes — filtro e legenda apontam
// exatamente para o que a grade mostra.
const PONTO = { brand: "bg-brand", ok: "bg-ok-600", warn: "bg-warn-500", bad: "bg-bad-600", neutral: "bg-slate-400" };
const COR_TEXTO = { brand: "text-brand-600", ok: "text-ok-700", warn: "text-warn-700", bad: "text-bad-700", neutral: "text-slate-500" };

const LEGENDA = [
  { cor: "brand", texto: "Compromisso" },
  { cor: "warn", texto: "Sessão, manutenção ou vencimento por vir" },
  { cor: "bad", texto: "Sessão, manutenção ou vencimento que já passou" },
  { cor: "neutral", texto: "Férias" },
  { cor: "ok", texto: "Aniversário de vida ou de casa" },
];

const K_FILTROS = "ml_calendario_filtros";
const FILTROS_PADRAO = Object.fromEntries(Object.keys(ORIGENS).map((k) => [k, true]));

// Mescla o salvo COM o padrão CHAVE A CHAVE: origem nova entra LIGADA em vez de
// sumir calada (filtro que descarta o desconhecido esconde dado sem avisar), e
// chave que não existe mais — "coletas", tirada em 27/08/2026 — é IGNORADA, em
// vez de ressuscitar uma origem que a tela nem sabe desenhar.
function lerFiltros() {
  const filtros = { ...FILTROS_PADRAO };
  try {
    const salvo = JSON.parse(localStorage.getItem(K_FILTROS) || "null");
    if (salvo && typeof salvo === "object") {
      for (const chave of Object.keys(FILTROS_PADRAO)) {
        if (chave in salvo) filtros[chave] = !!salvo[chave];
      }
    }
  } catch {
    /* sem localStorage (ou JSON estragado) vale o padrão: tudo ligado */
  }
  return filtros;
}

function gravarFiltros(filtros) {
  try {
    localStorage.setItem(K_FILTROS, JSON.stringify(filtros));
  } catch {
    /* sem localStorage a escolha só não persiste */
  }
}

/* Os vocabulários das telas DONAS, espelhados aqui porque o "+ Novo" grava nas
   coleções delas. O que precisa bater exatamente é o VALOR (a chave gravada);
   o rótulo é só o texto do select. Mexeu lá, mexa aqui:
     tipo de compromisso  → pages/Compromissos.jsx (TIPOS)
     tipo de manutenção   → pages/Manutencoes.jsx (TIPOS) */
const TIPOS_COMPROMISSO = [
  { valor: "reuniao", rotulo: "Reunião" },
  { valor: "visita", rotulo: "Visita" },
  { valor: "retorno", rotulo: "Retorno ao cliente" },
  { valor: "entrega", rotulo: "Entrega de laudo" },
  { valor: "cobranca", rotulo: "Cobrança" },
  { valor: "outro", rotulo: "Outro" },
];
const TIPOS_MANUTENCAO = [
  { valor: "preventiva", rotulo: "Preventiva" },
  { valor: "corretiva", rotulo: "Corretiva" },
  { valor: "calibracao", rotulo: "Calibração" },
];

// O rascunho do "+ Novo". `oQue` diz qual formulário está aberto; os campos de
// cada tipo moram separados para nenhum valor vazar de um lançamento para o
// outro quando a pessoa troca de aba no meio.
const VAZIO_NOVO = {
  oQue: "compromisso",
  titulo: "", compTipo: "reuniao", cliente: "", hora: "", obs: "",
  compParaTodos: false, compParticipantes: [],
  alvoTipo: "carro", alvoId: "", manTipo: "preventiva", descricao: "",
  pessoaId: "", retorno: "",
};

const COLECAO_DE = { compromisso: "compromissos", manutencao: "manutencoes", ferias: "rh_ferias" };
const ORIGEM_DE = { compromisso: "compromissos", manutencao: "manutencoes", ferias: "ferias" };
const FRASE_OK = {
  compromisso: "Compromisso criado.",
  manutencao: "Manutenção agendada.",
  ferias: "Férias marcadas.",
};

/* A conferência do agendamento de férias pelo motor da CLT
   (lib/rh/feriasAgenda.js): ERRO trava a gravação, AVISO informa e deixa
   passar — quem classifica é a lib, esta tela só mostra.
   O que NÃO entra aqui: saldo do período aquisitivo e contagem de frações.
   Essa conta depende do contexto do FIFO que mora na aba Férias do RH
   (components/rh/AbaFerias.jsx + lib/rh/clt.js), e refazê-la por conta própria
   daria veredito diferente do dela — pior que não afirmar. Por isso o
   formulário diz, em uma linha, o que ele não confere. */
function conferirFerias(inicioISO, retornoISO, outros) {
  const ano = anoRuim(retornoISO);
  if (ano) return [{ nivel: "erro", texto: `Confira o ano da data de retorno: ${ano}`}];
  const ini = parseData(inicioISO);
  const ret = parseData(retornoISO);
  // Campo ainda vazio: nada a conferir — o botão já fica travado sem o retorno,
  // e mensagem no meio da digitação só atrapalha.
  if (!ini || !ret) return [];
  const pares = validarPeriodo(ini, ret);
  if (temErro(pares)) return pares;
  return [
    ...pares,
    ...validarAgendamento({ inicio: ini, dias: diasEntreDatas(ini, ret), outros, abono: 0 }),
  ];
}

// A linha de filtros por origem. A escolha PERSISTE em localStorage — pedido
// do Léo: escolha de quadro não se perde ao sair da tela.
function FiltroOrigens({ filtros, aoAlternar, direcao }) {
  return (
    <div role="group" aria-label="Origens dos eventos" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      {Object.entries(ORIGENS).map(([chave, o]) => {
        if (o.soDirecao && !direcao) return null;
        return (
          <label key={chave} htmlFor={`flt-${chave}`} className="flex min-h-11 cursor-pointer items-center gap-1.5 text-sm text-slate-600">
            <input
              id={`flt-${chave}`}
              type="checkbox"
              checked={!!filtros[chave]}
              onChange={() => aoAlternar(chave)}
            />
            <span className={clsx("h-2 w-2 rounded-full", PONTO[o.cor])} />
            {o.rotulo}
          </label>
        );
      })}
    </div>
  );
}

function ODia({ diaISO, hojeISO, eventos, podeCriar, aoNovo, podeEquipe, aoEquipe, aoAbrirEquipe }) {
  const doDia = eventos.filter((e) => e.dia === diaISO);
  return (
    <Card id="calendario-dia" role="region" aria-label={`Eventos de ${dataLonga(diaISO)}`}>
      <SectionTitle
        titulo="O dia"
        sub={`${dataLonga(diaISO)}${diaISO === hojeISO ? " — hoje" : ""}`}
        acao={
          (podeCriar || podeEquipe) && (
            <span className="flex flex-wrap justify-end gap-2">
              {podeEquipe && (
                <button type="button" className={podeCriar ? "btn-outline" : "btn-primary"} onClick={aoEquipe}>
                  <Users size={16} strokeWidth={2.2} /> Equipe
                </button>
              )}
              {podeCriar && (
                <button type="button" className="btn-primary" onClick={aoNovo}>
                  <Plus size={16} strokeWidth={2.5} /> Novo
                </button>
              )}
            </span>
          )
        }
      />
      {doDia.length === 0 ? (
        <Empty>Nada marcado para este dia.</Empty>
      ) : (
        <div className="space-y-2">
          {doDia.map((e, i) => {
            const o = ORIGENS[e.origem];
            const Icone = o.icone;
            if (e.origem === "equipe") {
              return (
                <button
                  key={`${e.origem}-${e.agendaId}-${i}`}
                  type="button"
                  onClick={() => aoAbrirEquipe(e.agendaId)}
                  className="flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors hover:bg-slate-50"
                  style={{ borderColor: "var(--hairline)" }}
                >
                  <Icone size={16} strokeWidth={2.2} className={clsx("mt-0.5 shrink-0", COR_TEXTO[e.cor] || COR_TEXTO.neutral)} />
                  {e.hora && <span className="mt-0.5 shrink-0 font-display text-xs font-semibold tnum text-slate-500">{e.hora}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm text-slate-800">{e.texto}</span>
                    <span className="mt-1 block text-xs font-medium text-brand-700">Ver detalhes →</span>
                  </span>
                </button>
              );
            }
            return (
              <Link
                key={`${e.origem}-${i}`}
                to={o.link}
                title={`Abrir ${o.rotulo}`}
                className="flex items-start gap-2.5 rounded-xl border p-2.5 transition-colors hover:bg-slate-50"
                style={{ borderColor: "var(--hairline)" }}
              >
                <Icone size={16} strokeWidth={2.2} className={clsx("mt-0.5 shrink-0", COR_TEXTO[e.cor] || COR_TEXTO.neutral)} />
                {e.hora && (
                  <span className="mt-0.5 shrink-0 font-display text-xs font-semibold tnum text-slate-500">{e.hora}</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm text-slate-800">{e.texto}</span>
                  <span className="mt-1 block text-xs font-medium text-brand-700">Abrir {o.rotulo} →</span>
                  {/* A RESSALVA MORA NA LINHA, não num rodapé. "5 anos de casa"
                      lido sem a ressalva vira placa de bronze — e a admissão
                      destas fichas veio da primeira batida no relógio, não do
                      contrato. Aviso longe do número não é aviso. */}
                  {e.ressalva && (
                    <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{e.ressalva}</span>
                  )}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/* O lançamento direto do calendário. Cada tipo grava na coleção da tela DONA,
   com os MESMOS nomes de campo e status dela — campo divergente aqui viraria
   registro que a tela dona não enxerga. A data é sempre o dia escolhido na
   grade: é para isso que este formulário existe.
   Alvos e elenco chegam como null quando NÃO carregaram (≠ [] = nada
   cadastrado): o formulário diz qual dos dois é, em vez de mandar cadastrar
   algo que talvez já exista. */
function FormNovo({
  form, setForm, diaISO, direcao, carros, equipamentos, pessoas, ferias,
  usuarios = [], eu = "", salvando, aoSalvar, aoFechar,
  podeCompromisso = true, podeManutencao = true,
}) {
  if (!form) return null;
  const setCampo = (campo) => (e) => setForm({ ...form, [campo]: e.target.value });

  const alvos = form.alvoTipo === "carro" ? carros : equipamentos;
  const alvosAtivos = (alvos || []).filter((a) => a.ativo !== false);

  const achados = form.oQue === "ferias"
    ? conferirFerias(diaISO, form.retorno, (ferias || []).filter((r) => r.pessoaId === form.pessoaId))
    : [];
  const travado = temErro(achados);

  const valido =
    form.oQue === "compromisso"
      ? !!form.titulo.trim()
      : form.oQue === "manutencao"
        ? !!(form.descricao.trim() && form.alvoId)
        : !!(form.pessoaId && form.retorno) && !travado;

  return (
    <Modal titulo={`Novo lançamento — ${dataLonga(diaISO)}`} aberto={!!form} aoFechar={aoFechar}>
      <form
        aria-busy={salvando}
        onSubmit={(e) => {
          e.preventDefault();
          if (travado) return; // erro trava; aviso não
          aoSalvar();
        }}
        className="space-y-4"
      >
        <div role="group" aria-label="O que lançar">
          <span className="label">O que lançar</span>
          <Segmented
            opcoes={[
              // Cada opção segue a página liberada em Acessos (mesma régua do ml-sync).
              ...(podeCompromisso ? [{ valor: "compromisso", rotulo: "Compromisso" }] : []),
              ...(podeManutencao ? [{ valor: "manutencao", rotulo: "Manutenção" }] : []),
              // Férias mexem em rh_ferias, coleção da direção — o servidor
              // recusa os demais papéis, e oferecer o que vai dar 403 é pior
              // que não oferecer.
              ...(direcao ? [{ valor: "ferias", rotulo: "Férias" }] : []),
            ]}
            valor={form.oQue}
            onChange={(v) => setForm({ ...form, oQue: v })}
          />
        </div>

        {form.oQue === "compromisso" && (
          <>
            <div>
              <label className="label" htmlFor="nv-titulo">O que é</label>
              <input id="nv-titulo" type="text" className="input" value={form.titulo} onChange={setCampo("titulo")} autoFocus required />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>div]:min-w-0">
              <div>
                <label className="label" htmlFor="nv-comp-tipo">Tipo</label>
                <select id="nv-comp-tipo" className="select" value={form.compTipo} onChange={setCampo("compTipo")}>
                  {TIPOS_COMPROMISSO.map((t) => (
                    <option key={t.valor} value={t.valor}>{t.rotulo}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="nv-cliente">Cliente</label>
                <input id="nv-cliente" type="text" className="input" value={form.cliente} onChange={setCampo("cliente")} />
              </div>
              <div>
                <label className="label" htmlFor="nv-hora">Hora</label>
                <input id="nv-hora" type="time" className="input" value={form.hora} onChange={setCampo("hora")} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="nv-obs">Observações</label>
              <textarea id="nv-obs" className="input" rows={2} value={form.obs} onChange={setCampo("obs")} />
            </div>
            {/* Mesma régua de Compromissos: toda a equipe, pessoas escolhidas ou, sem ninguém, só você. */}
            <div>
              <span className="label">Quem participa</span>
              <Segmented
                opcoes={[{ valor: "todos", rotulo: "Toda a equipe" }, { valor: "pessoas", rotulo: "Escolher pessoas" }]}
                valor={form.compParaTodos ? "todos" : "pessoas"}
                onChange={(v) => setForm({ ...form, compParaTodos: v === "todos" })}
              />
              {!form.compParaTodos && (
                <div className="mt-2">
                  <SeletorPessoas usuarios={usuarios} valor={form.compParticipantes} onChange={(v) => setForm({ ...form, compParticipantes: v })} ocultar={[eu]} vazio="Só você" />
                </div>
              )}
              <p className="mt-1 text-xs text-slate-500">
                {form.compParaTodos ? "Aparece para todos." : form.compParticipantes.length ? "Só as pessoas escolhidas e você veem." : "Sem ninguém escolhido, só você vê."}
              </p>
            </div>
          </>
        )}

        {form.oQue === "manutencao" && (
          <>
            <div role="group" aria-label="Manutenção de quê">
              <span className="label">Manutenção de quê</span>
              <Segmented
                opcoes={[
                  { valor: "carro", rotulo: "Carro" },
                  { valor: "equipamento", rotulo: "Equipamento" },
                ]}
                valor={form.alvoTipo}
                onChange={(v) => setForm({ ...form, alvoTipo: v, alvoId: "" })}
              />
            </div>
            <div>
              {alvosAtivos.length === 0 ? (
                <>
                  {/* Sem select para apontar, o rótulo é <span>: htmlFor para
                      um id que não existe na tela não é rótulo de nada. */}
                  <span className="label">{form.alvoTipo === "carro" ? "Carro" : "Equipamento"}</span>
                  <p className="text-sm text-slate-500">
                    {alvos === null
                      ? `Não consegui carregar ${form.alvoTipo === "carro" ? "a frota" : "os equipamentos"} agora — feche e tente de novo.`
                      : form.alvoTipo === "carro"
                        ? "Nenhum carro ativo — a frota se cadastra em Manutenções."
                        : "Nenhum equipamento ativo — cadastre em Manutenções."}
                  </p>
                </>
              ) : (
                <>
                  <label className="label" htmlFor="nv-alvo">{form.alvoTipo === "carro" ? "Carro" : "Equipamento"}</label>
                  <select id="nv-alvo" className="select" value={form.alvoId} onChange={setCampo("alvoId")} required>
                    <option value="">— escolha —</option>
                    {alvosAtivos.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.nome}{a.placa ? ` — ${a.placa}` : ""}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>div]:min-w-0">
              <div>
                <label className="label" htmlFor="nv-man-tipo">Tipo</label>
                <select id="nv-man-tipo" className="select" value={form.manTipo} onChange={setCampo("manTipo")}>
                  {TIPOS_MANUTENCAO.map((t) => (
                    <option key={t.valor} value={t.valor}>{t.rotulo}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="nv-desc">O que será feito</label>
                <input id="nv-desc" type="text" className="input" value={form.descricao} onChange={setCampo("descricao")} required />
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Entra como <strong>agendada</strong> para {dataLonga(diaISO)}. Custo e próxima manutenção se lançam em Manutenções, na hora de dar por feita.
            </p>
          </>
        )}

        {form.oQue === "ferias" && (
          <>
            <div>
              {!pessoas || pessoas.length === 0 ? (
                <>
                  <span className="label">Pessoa</span>
                  <p className="text-sm text-slate-500">
                    {pessoas === null
                      ? "Não consegui carregar o quadro agora — feche e tente de novo."
                      : "Ninguém no quadro ainda — as pessoas moram no módulo RH."}
                  </p>
                </>
              ) : (
                <>
                  <label className="label" htmlFor="nv-pessoa">Pessoa</label>
                  <select id="nv-pessoa" className="select" value={form.pessoaId} onChange={setCampo("pessoaId")} required>
                    <option value="">— escolha —</option>
                    {pessoas.map((p) => (
                      <option key={p.id} value={p.id}>{p.nome}</option>
                    ))}
                  </select>
                </>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>div]:min-w-0">
              <div>
                <span className="label">Início</span>
                <p className="text-sm text-slate-700">{dataLonga(diaISO)}</p>
              </div>
              <div>
                <label className="label" htmlFor="nv-retorno">Retorno (dia em que volta)</label>
                <input id="nv-retorno" type="date" className="input" value={form.retorno} onChange={setCampo("retorno")} required />
              </div>
            </div>
            {achados.map((a, i) => (
              <p key={i} className={a.nivel === "erro" ? "text-sm font-medium text-bad-700" : "text-sm text-warn-700"}>
                {a.texto}
              </p>
            ))}
            <p className="text-xs text-slate-500">
              Daqui saem as datas e a sobreposição. O saldo do período aquisitivo e o fracionamento (art. 134) quem confere é a aba Férias do RH — confira lá depois de marcar.
            </p>
          </>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-outline" onClick={aoFechar}>Cancelar</button>
          <button type="submit" className="btn-primary" disabled={salvando || !valido}>
            {salvando ? "Gravando..." : "Gravar"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Calendario() {
  const sessao = getSessao();
  const direcao = ehDirecao(sessao);
  // "+ Novo" do Calendário: o Calendário em si é só leitura para a equipe, mas
  // quem tem Compromissos ou Manutenções liberado lança esses itens daqui também
  // (pedido de 18/12/2026). Férias seguem só da direção.
  const lancaCompromisso = podeEditar(sessao, "compromissos");
  const lancaManutencao = podeEditar(sessao, "manutencoes");
  const editavel = direcao || lancaCompromisso || lancaManutencao;

  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [atualizando, setAtualizando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [dia, setDia] = useState(null); // dia escolhido na grade; null = hoje
  const [params, setParams] = useSearchParams();
  // Agenda da equipe (ml-agenda). null = ainda não carregou ou falhou: o resto do calendário segue de pé.
  const [agenda, setAgenda] = useState(null);
  const [agendaUsers, setAgendaUsers] = useState({ usuarios: [], eu: "", direcao: false });
  const [formEquipe, setFormEquipe] = useState(null); // { evento? , tipo? }
  const [verEquipe, setVerEquipe] = useState(null); // id do evento aberto

  /* O ANO QUE A GRADE ESTÁ MOSTRANDO. Aniversário se repete todo ano, então a
     ocorrência de 2029 só existe quando alguém navega até 2029 — e é a grade
     que sabe onde o dedo está.

     `useCallback` sem dependência NÃO É ZELO: o efeito lá dentro do
     CalendarioMes depende desta função, e uma função nova a cada render faria
     o efeito rodar a cada render, que chama setState, que renderiza de novo —
     laço infinito. Só `setAnoVisivel` entra, e ele é estável. */
  const [anoVisivel, setAnoVisivel] = useState(() => Number(ymdLocal(new Date()).slice(0, 4)));
  const aoMudarMes = useCallback((ancora) => {
    const a = Number(String(ancora).slice(0, 4));
    if (Number.isInteger(a)) setAnoVisivel(a);
  }, []);
  const [filtros, setFiltros] = useState(lerFiltros);
  // Apoio do "+ Novo". null = não carregou (≠ [] = nada cadastrado).
  const [carros, setCarros] = useState(null);
  const [equipamentos, setEquipamentos] = useState(null);
  const [pessoas, setPessoas] = useState(null);
  const [formNovo, setFormNovo] = useState(null);
  const [salvando, setSalvando] = useState(false);
  // "Hoje" é ESTADO, não conta do render: esta tela fica aberta de um dia para
  // o outro e o dia congelado mentiria os prazos (padrão do exemplar).
  const [hojeISO, setHojeISO] = useState(() => ymdLocal(new Date()));

  const recarregar = useCallback(() => {
    setAtualizando(true);
    setHojeISO(ymdLocal(new Date()));
    const s = getSessao();
    const querRH = ehDirecao(s);

    Promise.allSettled([
      listar("compromissos"),
      listar("licitacoes"),
      listar("manutencoes"),
      // Férias e vencimentos são assunto da direção — para os demais nem se
      // pede (a porta devolve 403). Cada uma com o seu próprio tratamento de
      // falha: RH que recusa ou cai não pode apagar as outras origens da tela.
      querRH ? listar("rh_ferias") : Promise.resolve([]),
      querRH ? listar("rh_vencimentos") : Promise.resolve([]),
      /* O QUADRO INTEIRO, não o `elenco`. O elenco só devolve id, nome e
         apelido — e de propósito: ele não tem trava de papel, serve de lista
         para escolher gente. Data de nascimento e de admissão são dado pessoal
         e saem por rh_pessoas, que a porta só abre para a direção. */
      querRH ? listar("rh_pessoas") : Promise.resolve([]),
    ]).then((r) => {
      const nomes = ["compromissos", "licitações", "manutenções"];
      const falhas = nomes.filter((_, i) => r[i].status === "rejected");
      if (falhas.length) {
        // Melhor parar do que mostrar um mês pela metade como se fosse inteiro.
        const motivo = r.slice(0, 3).find((x) => x.status === "rejected")?.reason?.message || "";
        setErro(`Não consegui carregar: ${falhas.join(", ")}. ${motivo}`.trim());
        // Depois da primeira carga boa o ErroModulo não aparece mais (vm já
        // existe): sem este aviso a agenda ficava velha sob a data de hoje,
        // em silêncio.
        setAviso({ tipo: "erro", texto: "Não consegui atualizar agora. O que está na tela pode ser da última carga." });
        return;
      }
      // RH que falhou vira LACUNA DECLARADA, não lista vazia: calendário sem a
      // linha de férias não é calendário sem férias marcadas.
      const rhFalhas = querRH
        ? ["férias", "vencimentos", "aniversários"].filter((_, i) => r[3 + i].status === "rejected")
        : [];
      const equipe = escopoEquipe({
        pessoas: r[5].status === "fulfilled" ? r[5].value : [],
        ferias: r[3].status === "fulfilled" ? r[3].value : [],
        vencimentos: r[4].status === "fulfilled" ? r[4].value : [],
      });
      setPessoas(r[5].status === "fulfilled" ? equipe.pessoas.filter(p => p.ativo !== false) : null);
      setDados({
        compromissos: compromissosVisiveis(r[0].value, s),
        licitacoes: r[1].value,
        manutencoes: r[2].value,
        ferias: equipe.ferias,
        vencimentos: equipe.vencimentos,
        quadro: equipe.pessoas,
        rhFalhas,
      });
      setErro(null);
    }).finally(() => setAtualizando(false));

    // Apoio do "+ Novo", fora da agenda: alvos da manutenção e, para a direção,
    // o elenco das férias. Se falharem, o mês continua de pé e o formulário diz
    // que não carregou.
    if (ehDirecao(s) || podeEditar(s, "manutencoes")) {
      listar("carros").then(setCarros).catch(() => setCarros(null));
      listar("equipamentos").then(setEquipamentos).catch(() => setEquipamentos(null));
    }
  }, []);

  useEffect(() => {
    recarregar();
  }, [recarregar]);

  /* A AGENDA DA EQUIPE carrega à parte: se ela falhar, o resto do calendário continua inteiro.
     Pede o ano de hoje e o que está na grade (aniversário e férias cruzam o virar do ano). */
  const carregarAgenda = useCallback(async () => {
    const anoHoje = Number(ymdLocal(new Date()).slice(0, 4));
    const de = `${Math.min(anoHoje, anoVisivel)}-01-01`;
    const ate = `${Math.max(anoHoje, anoVisivel)}-12-31`;
    try { setAgenda(await agendaListar(de, ate)); } catch { /* sem a agenda da equipe a grade mostra o resto */ }
  }, [anoVisivel]);
  useEffect(() => { void carregarAgenda(); }, [carregarAgenda]);
  useEffect(() => {
    agendaUsuarios().then(setAgendaUsers).catch(() => {});
  }, []);
  useEffect(() => {
    const aoVoltar = () => { if (document.visibilityState === "visible") void carregarAgenda(); };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => document.removeEventListener("visibilitychange", aoVoltar);
  }, [carregarAgenda]);
  // Vindo do aviso do sino (/calendario?dia=AAAA-MM-DD): abre no dia do evento.
  useEffect(() => {
    const d = params.get("dia");
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) { setDia(d); setAnoVisivel(Number(d.slice(0, 4))); const p = new URLSearchParams(params); p.delete("dia"); setParams(p, { replace: true }); }
  }, [params, setParams]);

  // Voltou para a aba: refaz a conta do dia e busca o que chegou.
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState === "visible") recarregar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
    };
  }, [recarregar]);

  const alternarFiltro = (chave) => {
    setFiltros((f) => {
      const novo = { ...f, [chave]: !f[chave] };
      gravarFiltros(novo);
      return novo;
    });
  };

  // Gravou numa origem que estava desligada no filtro? Liga: "gravei e não
  // apareceu" é indistinguível de "não gravou".
  const ligarFiltro = (chave) => {
    setFiltros((f) => {
      if (f[chave]) return f;
      const novo = { ...f, [chave]: true };
      gravarFiltros(novo);
      return novo;
    });
  };

  const vm = useMemo(() => {
    if (!dados) return null;
    // Sem hora vai para o fim do dia ("99:99"), como na lista de compromissos.
    const horaDe = (e) => e.hora || "99:99";
    /* DOIS ANOS: o de hoje e o que está na tela. Só o visível deixaria os
       cartões "hoje" e "nesta semana" perderem aniversário quando alguém
       estivesse folheando outro ano — número da tela discordando da grade. */
    const anos = [...new Set([Number(hojeISO.slice(0, 4)), anoVisivel])].filter(Number.isInteger);
    const daEquipe = agenda ? expandirEventos(agenda.eventos, agenda.nomes) : [];
    const eventos = [...montarEventos(dados, hojeISO, anos), ...daEquipe]
      .filter((e) => filtros[e.origem])
      .sort((a, b) => a.dia.localeCompare(b.dia) || horaDe(a).localeCompare(horaDe(b)));

    const porDia = {};
    for (const e of eventos) {
      if (!porDia[e.dia]) porDia[e.dia] = [];
      porDia[e.dia].push({ cor: e.cor, rotulo: e.hora ? `${e.hora} ${e.texto}` : e.texto });
    }

    // Os cartões contam o que o calendário mostra: origem desligada no filtro
    // sai da conta junto — número e grade nunca discordam.
    const atrasaveis = ["compromissos", "manutencoes"];

    return {
      eventos,
      porDia,
      rhFalhas: dados.rhFalhas || [],
      /* A CONTAGEM DE QUEM NÃO TEM A DATA. Sem ela, um calendário sem
         aniversário nenhum é indistinguível de um calendário quebrado — e é
         exatamente o estado de hoje: as fichas nasceram do relógio de ponto,
         que não sabe data de nascimento. Zero por falta de cadastro e zero por
         não haver ninguém têm a mesma aparência e significados opostos. */
      faltamDatas: aniversariosDoAno(dados.quadro || [], Number(hojeISO.slice(0, 4))),
      hoje: eventos.filter((e) => diasEntre(hojeISO, e.dia) === 0).length,
      semana: eventos.filter((e) => {
        const d = diasEntre(hojeISO, e.dia);
        return d >= 0 && d <= 6;
      }).length,
      atrasados: eventos.filter((e) => atrasaveis.includes(e.origem) && diasEntre(hojeISO, e.dia) < 0).length,
      semData: filtros.compromissos ? dados.compromissos.filter((c) => !c.feito && !c.data).length : 0,
    };
  }, [dados, hojeISO, filtros, anoVisivel, agenda]);

  const diaVisto = dia || hojeISO;
  const foraNoDiaVisto = useMemo(() => (agenda && filtros.equipe ? foraNoDia(agenda.eventos, diaVisto, agenda.nomes) : []), [agenda, filtros.equipe, diaVisto]);
  const eventoAberto = verEquipe && agenda ? agenda.eventos.find((e) => e.id === verEquipe) : null;
  const aposAgenda = (texto) => { setFormEquipe(null); setVerEquipe(null); ligarFiltro("equipe"); setAviso({ tipo: "ok", texto }); void carregarAgenda(); };

  const gravarNovo = async () => {
    const f = formNovo;
    let registro;

    if (f.oQue === "compromisso") {
      registro = {
        titulo: f.titulo.trim(),
        tipo: f.compTipo,
        cliente: f.cliente.trim(),
        data: diaVisto,
        hora: f.hora,
        obs: f.obs.trim(),
        feito: false,
        criador: getSessao()?.usuario || "",
        paraTodos: !!f.compParaTodos,
        participantes: f.compParaTodos ? [] : f.compParticipantes,
      };
    } else if (f.oQue === "manutencao") {
      const alvo = ((f.alvoTipo === "carro" ? carros : equipamentos) || []).find((a) => a.id === f.alvoId);
      // O nome do alvo é CARIMBO — a tela de Manutenções conta com ele para o
      // histórico não quebrar quando o carro é renomeado. Sem conseguir
      // resolvê-lo, melhor não gravar do que gravar "(alvo sem nome)".
      if (!alvo) {
        return setAviso({ tipo: "erro", texto: "Não consegui identificar o carro/equipamento escolhido. Recarregue a página e tente de novo." });
      }
      registro = {
        alvoTipo: f.alvoTipo,
        alvoId: f.alvoId,
        alvoNome: alvo.nome,
        tipo: f.manTipo,
        descricao: f.descricao.trim(),
        data: diaVisto,
        status: "agendada",
      };
    } else {
      const pessoa = (pessoas || []).find((p) => p.id === f.pessoaId);
      if (!pessoa) {
        return setAviso({ tipo: "erro", texto: "Não consegui identificar a pessoa escolhida. Recarregue a página e tente de novo." });
      }
      registro = {
        pessoaId: f.pessoaId,
        pessoaNome: pessoa.nome, // CARIMBO: a ficha pode sair do quadro depois
        inicio: diaVisto,
        retorno: f.retorno,
        status: "marcada",
        abonoDias: 0, // nada vendido: aqui o zero é fato, não dado ausente
      };
    }

    setSalvando(true);
    try {
      await salvar(COLECAO_DE[f.oQue], registro);
      setFormNovo(null);
      setAviso({ tipo: "ok", texto: FRASE_OK[f.oQue] });
      ligarFiltro(ORIGEM_DE[f.oQue]);
      recarregar();
    } catch (e) {
      setAviso({ tipo: "erro", texto: e.message });
    } finally {
      setSalvando(false);
    }
  };

  if (erro && !vm && !atualizando) return <ErroModulo mensagem={erro} aoTentar={recarregar} />;
  if (!vm) return <CarregandoModulo />;

  return (
    <div>
      <Aviso aviso={aviso} aoFechar={() => setAviso(null)} />
      {erro && (
        <div role="alert" className="mb-4 rounded-xl border border-bad-200 bg-bad-50 p-3 text-sm text-bad-800">
          <p>Não foi possível atualizar. Os dados abaixo são da última carga.</p>
          <p className="mt-1 break-words">{erro}</p>
          <button type="button" className="btn-outline mt-2 min-h-11" disabled={atualizando} onClick={recarregar}>
            {atualizando ? "Atualizando…" : "Tentar atualizar novamente"}
          </button>
        </div>
      )}
      <PageTitle
        titulo="Calendário"
        descricao="A agenda de tudo num lugar só — clique num dia para ver o detalhe e no evento para abrir o módulo."
      />

      {direcao && <details className="mb-3 rounded-xl border bg-white p-3 text-sm text-slate-600"><summary className="cursor-pointer font-semibold">Como as datas entram no calendário</summary><div className="mt-2">
        <p>🎂 Aniversários pessoais vêm do nascimento e 🏅 aniversários de empresa vêm da admissão em <Link className="font-semibold underline" to="/rh?aba=pessoas">RH → Pessoas</Link>. 📄 Documentos e treinamentos vêm da data em <Link className="font-semibold underline" to="/rh?aba=vencimentos">RH → Vencimentos</Link>.</p>
        <p className="mt-1">Ao salvar no RH e abrir o calendário, as datas aparecem aqui. Use os filtros abaixo para escolher o que ver.</p>
      </div></details>}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard rotulo="Hoje" valor={String(vm.hoje)} tom={vm.hoje > 0 ? "brand" : "neutral"} icone={CalendarDays} />
        <StatCard rotulo="Esta semana" valor={String(vm.semana)} tom="neutral" icone={CalendarRange} />
        <StatCard
          rotulo="Atrasados"
          valor={String(vm.atrasados)}
          tom={vm.atrasados > 0 ? "bad" : "ok"}
          icone={AlertTriangle}
          sub={vm.atrasados > 0 ? "compromissos e manutenções" : undefined}
        />
        <Link to="/compromissos" className="rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
          <StatCard rotulo="Sem data" valor={String(vm.semData)} tom="neutral" icone={CircleDot} sub="Abrir Compromissos →" />
        </Link>
      </div>

      {foraNoDiaVisto.length > 0 && (
        <section aria-label="Quem está fora" className="mb-4 rounded-xl border bg-white p-3" style={{ borderColor: "var(--hairline)" }}>
          <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><UserCheck size={14} aria-hidden="true" />{diaVisto === hojeISO ? "Fora hoje" : `Fora em ${dataLonga(diaVisto)}`}</h2>
          <ul className="flex flex-wrap gap-2">
            {foraNoDiaVisto.map((f) => (
              <li key={`${f.agendaId}-${f.usuario}`}>
                <button type="button" onClick={() => setVerEquipe(f.agendaId)} className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700 hover:bg-slate-200">
                  <strong className="font-semibold">{f.nome.split(" ")[0]}</strong>
                  <span className="text-xs text-slate-500">{tipoDaAgenda(f.tipo).rotulo.toLowerCase()} até {f.ate.split("-").reverse().slice(0, 2).join("/")}{f.responsaveis.length ? ` · resp.: ${f.responsaveis.map((r) => r.split(" ")[0]).join(", ")}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <Card className="min-w-0">
          <FiltroOrigens filtros={filtros} aoAlternar={alternarFiltro} direcao={direcao} />
          {!Object.entries(ORIGENS).some(([chave, origem]) => (!origem.soDirecao || direcao) && filtros[chave]) && (
            <p role="status" className="mb-3 text-sm text-slate-600">Nenhuma origem selecionada. Marque uma das opções acima para exibir seus eventos.</p>
          )}
          {vm.rhFalhas.length > 0 && (
            <p role="status" className="mb-3 text-xs text-warn-700">
              Não consegui carregar {vm.rhFalhas.join(" e ")} do RH agora — o que falta na grade não é ausência de registro.
              {" "}<button type="button" className="min-h-11 underline" disabled={atualizando} onClick={recarregar}>{atualizando ? "Atualizando…" : "Tentar novamente"}</button>
            </p>
          )}
          {/* O AVISO FICA ONDE A PESSOA ESTÁ OLHANDO: em cima da grade, não numa
              tela de configuração. E só para quem pode consertar (a direção é
              quem edita a ficha) e só quando o filtro de aniversários está
              ligado — aviso sobre coisa desligada é ruído. */}
          {direcao && filtros.aniversarios && vm.faltamDatas.semNascimento > 0 && (
            <p className="mb-3 text-xs text-slate-500">
              {vm.faltamDatas.semNascimento === vm.faltamDatas.ativos
                ? `Nenhuma das ${vm.faltamDatas.ativos} pessoas do quadro tem data de nascimento na ficha`
                : `${vm.faltamDatas.semNascimento} de ${vm.faltamDatas.ativos} pessoas do quadro estão sem data de nascimento na ficha`}
              {" "}— por isso o aniversário delas não aparece aqui. Preenche em{" "}
              <Link to="/rh?aba=pessoas" className="underline">RH → Pessoas</Link>.
            </p>
          )}
          <CalendarioMes
            eventosPorDia={vm.porDia}
            diaSelecionado={diaVisto}
            aoEscolherDia={setDia}
            aoMudarMes={aoMudarMes}
          />
          <a href="#calendario-dia" className="btn-outline mt-3 min-h-11 w-full whitespace-normal text-center">
            Ver eventos de {dataLonga(diaVisto)} ↓
          </a>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t pt-3" style={{ borderColor: "var(--hairline)" }}>
            {LEGENDA.map((l) => (
              <span key={l.cor} className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className={clsx("h-1.5 w-1.5 rounded-full", PONTO[l.cor])} />
                {l.texto}
              </span>
            ))}
          </div>
        </Card>

        <ODia
          diaISO={diaVisto}
          hojeISO={hojeISO}
          eventos={vm.eventos}
          podeCriar={editavel}
          aoNovo={() => setFormNovo({ ...VAZIO_NOVO, oQue: direcao || lancaCompromisso ? "compromisso" : "manutencao" })}
          podeEquipe={!!agenda?.podeCriar}
          aoEquipe={() => setFormEquipe({})}
          aoAbrirEquipe={setVerEquipe}
        />
      </div>

      {formEquipe && (
        <FormEventoEquipe
          dia={diaVisto}
          usuarios={agendaUsers.usuarios}
          eu={agendaUsers.eu}
          direcao={agendaUsers.direcao}
          evento={formEquipe.evento}
          aoFechar={() => setFormEquipe(null)}
          aoSalvo={aposAgenda}
        />
      )}
      {eventoAberto && !formEquipe && (
        <DetalheEventoEquipe
          evento={eventoAberto}
          nomes={agenda.nomes}
          aoFechar={() => setVerEquipe(null)}
          aoEditar={(ev) => { setVerEquipe(null); setFormEquipe({ evento: ev }); }}
          aoMudou={aposAgenda}
        />
      )}

      {editavel && (
        <FormNovo
          form={formNovo}
          setForm={setFormNovo}
          usuarios={agendaUsers.usuarios}
          eu={agendaUsers.eu}
          diaISO={diaVisto}
          direcao={direcao}
          podeCompromisso={direcao || lancaCompromisso}
          podeManutencao={direcao || lancaManutencao}
          carros={carros}
          equipamentos={equipamentos}
          pessoas={pessoas}
          ferias={dados.ferias}
          salvando={salvando}
          aoSalvar={gravarNovo}
          aoFechar={() => setFormNovo(null)}
        />
      )}
    </div>
  );
}
