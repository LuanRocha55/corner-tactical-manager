// Relógio dia a dia da carreira.
//
// Dois campos no coach:
// - currentDate: HOJE na carreira (o que o jogador vê).
// - matchDate: dia do próximo compromisso do clube (jogo ou Data FIFA). No dia
//   do jogo os dois são iguais, então todo o código da partida continua lendo
//   currentDate como "hoje" (igual a antes, quando currentDate era sempre o
//   dia do próximo jogo).
//
// Cada dia é processado quando COMEÇA (ao entrar nele): processDay(coach) roda
// a passagem do tempo de coach.currentDate. advanceOneDay() vai para o dia
// seguinte e o processa; nunca passa do matchDate. O pós-jogo
// (applyMatchResults) leva currentDate para o dia seguinte ao jogo e chama
// processDay para ele. coach.lastProcessedDate impede processar o mesmo dia
// duas vezes.
//
// Ordem do processamento de um dia (processDay):
//  1. Virada de mês (só quando o mês muda em relação a lastClosedMonthIdx):
//     contratos -1 mês, fim de contrato, prorrogação, folha e patrocínio.
//  2. Contratos do clube (mangas) e Federação (advanceContracts).
//  3. Lista "Sem clube" (vencidos saem na virada; quem saiu por contrato entra).
//  4. Mercado (runMarketTick: prazos, empréstimos, pré-contratos, propostas,
//     observados, caixa no vermelho).
//  5. Mesa de negociação (advanceDeals: respostas, prazos, propostas novas).
//  6. Energia: um dia da recuperação do último jogo (energy.js). Grava elenco
//     e depois coach.
//  7. Inbox: notícias do Mercado, contratos/Federação, mesa.
//  8. Eventos da Presidência: vence decisões com prazo; na virada, oferta do mês.
//     Lista da seleção: aviso, prazo e fechamento (nationalList.js).
//  9. Inbox: fechamento mensal, caixa crítico, contratos no fim, saídas, prorrogações.
import { Storage } from "./appStorage.js";
import { careerRNG } from "./rng.js";
import {
  squad,
  saveToLocal,
  ensureCaptain,
  releaseExpiredContracts,
  rolloverExpiredContracts,
} from "./appCore.js";
import { settleExpiredEvents, maybeOfferMonthEvent } from "./careerEvents.js";
import { runMarketTick, postMarketNews } from "./marketData.js";
import { advanceDeals, pendingDeals } from "./dealDesk.js";
import { escapeHtml, formatGameDateShort, formatMoney, parseGameDate, toGameDateStr } from "./appUtils.js";
import { processMonthlyFinances, toFreeAgentEntries, pruneFreeAgents } from "./financeEngine.js";
import { advanceContracts } from "./clubContracts.js";
import { recoverOneDay } from "./energy.js";

/** Motivos de parada de advanceToMatchDay (algo pede decisão do usuário). */
export const DAY_STOPS = Object.freeze(["proposal", "negotiation", "event", "federation", "sponsor", "nationalList"]);

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const addDaysISO = (iso, n) => {
  const d = parseGameDate(iso);
  d.setDate(d.getDate() + n);
  return toGameDateStr(d);
};
const monthIdx = (dt) => dt.getFullYear() * 12 + dt.getMonth();

/** Dia do próximo compromisso. Save antigo (sem matchDate): o próprio currentDate. */
export function matchDayOf(coach) {
  const m = coach?.matchDate;
  if (typeof m === "string" && ISO.test(m)) return m;
  return coach?.currentDate || null;
}

/** Hoje é o dia do jogo (ou da Data FIFA)? */
export function isMatchDay(coach) {
  return Boolean(coach?.currentDate) && coach.currentDate >= matchDayOf(coach);
}

/**
 * Normaliza o relógio de um coach carregado. Save antigo abre no dia do jogo
 * (matchDate = currentDate), como sempre abriu. Devolve true se mudou algo.
 */
export function normalizeCoachClock(coach) {
  if (!coach?.currentDate) return false;
  let changed = false;
  if (typeof coach.matchDate !== "string" || !ISO.test(coach.matchDate) || coach.matchDate < coach.currentDate) {
    coach.matchDate = coach.currentDate;
    changed = true;
  }
  return changed;
}

/**
 * Depois de um pulo de calendário (Data FIFA, virada de temporada): hoje é o
 * dia do próximo compromisso, e esse dia conta como já processado (o pulo já
 * rodou o Mercado). Meses virados no pulo fecham no próximo dia processado.
 */
export function landOnMatchDay(coach) {
  if (!coach?.currentDate) return;
  coach.matchDate = coach.currentDate;
  coach.lastProcessedDate = coach.currentDate;
  // O pulo cobre os dias de descanso que faltavam.
  recoverOneDay(squad.filter(Boolean), 1);
}

/**
 * Passagem do tempo de coach.currentDate (ver a ordem no topo do arquivo).
 * Altera e grava coach e elenco. Devolve { processed, date, stops }, em que
 * stops lista o que pede decisão do usuário: [{ kind, ... }].
 */
export async function processDay(coach) {
  const date = coach?.currentDate;
  const out = { processed: false, date, stops: [] };
  if (!date) return out;
  if (coach.lastProcessedDate && coach.lastProcessedDate >= date) return out;
  coach.lastProcessedDate = date;
  out.processed = true;

  const validSquad = squad.filter(Boolean);
  const d = parseGameDate(date);
  // Último mês já fechado. Sem o marco (save antigo), vale o mês de ontem.
  const lastClosed = Number.isFinite(Number(coach.lastClosedMonthIdx))
    ? Number(coach.lastClosedMonthIdx)
    : monthIdx(parseGameDate(addDaysISO(date, -1)));
  const monthsToClose = Math.max(0, Math.min(12, monthIdx(d) - lastClosed));
  coach.lastClosedMonthIdx = monthIdx(d);

  // Migração única: antes desta regra o contrato parava em 0 sem efeito,
  // então saves antigos têm elencos inteiros zerados. Eles ganham de 6 a
  // 24 meses (semente da carreira), para não vencer todos juntos.
  if (!coach.contractExpiryRule) {
    validSquad.forEach((p) => {
      if (p.contractMonths === 0) {
        p.contractMonths = careerRNG("contract-migration", p.id).int(6, 24);
      }
    });
    coach.contractExpiryRule = 1;
  }

  // 1. Virada de mês: contratos e finanças mensais (TV/patrocínio x folha).
  const expiringSoon = [];
  const departedByContract = [];
  const rolledOverContracts = new Map();
  let monthlyFin = null;
  for (let m = 0; m < monthsToClose; m++) {
    validSquad.forEach((p) => {
      // Emprestado ao clube: quem manda no prazo é o empréstimo.
      if (p.loan) return;
      if (p.contractMonths === undefined) p.contractMonths = 24;
      if (p.contractMonths > 0) p.contractMonths--;
      if (p.contractMonths === 6 || p.contractMonths === 1) {
        expiringSoon.push({ id: p.id, name: p.name, months: p.contractMonths });
      }
    });
    // Contrato zerado sai na virada do mês, antes da folha desse mês.
    departedByContract.push(...releaseExpiredContracts(validSquad));
    // Quem não pôde sair (elenco no mínimo) fica prorrogado mês a mês,
    // recebendo salário, até haver reposição ou renovação.
    for (const p of rolloverExpiredContracts(validSquad)) {
      rolledOverContracts.set(p.id, p);
    }
    const fin = processMonthlyFinances(coach, validSquad, date);
    monthlyFin = monthlyFin
      ? {
          sponsorIncome: monthlyFin.sponsorIncome + fin.sponsorIncome,
          payrollExpense: monthlyFin.payrollExpense + fin.payrollExpense,
          netMonthly: monthlyFin.netMonthly + fin.netMonthly,
          lastPayroll: fin.payrollExpense,
        }
      : { ...fin, lastPayroll: fin.payrollExpense };
  }

  // 2. Mangas e Federação.
  const contracts = advanceContracts(coach, validSquad, monthsToClose);
  if (monthlyFin) {
    monthlyFin.sponsorIncome += contracts.sleeveIncome;
    monthlyFin.netMonthly += contracts.sleeveIncome;
  }
  for (const msg of contracts.messages) {
    if (msg?.type === "federation") out.stops.push({ kind: "federation", id: msg.id });
    else if (String(msg?.id || "").startsWith("contrato-mangas-oferta")) out.stops.push({ kind: "sponsor", id: msg.id });
  }

  // 3. Lista "Sem clube": vence quem passou 6 meses sem ser contratado e
  // entra quem acabou de sair por fim de contrato.
  if (monthsToClose > 0) {
    coach.freeAgents = pruneFreeAgents(coach.freeAgents, date);
  }
  if (departedByContract.length > 0) {
    coach.freeAgents = [
      ...(coach.freeAgents || []),
      ...toFreeAgentEntries(departedByContract, date, coach.teamName || ""),
    ];
    const departedIds = new Set(departedByContract.map((p) => p.id));
    coach.proposals = (coach.proposals || []).filter((x) => !departedIds.has(x.playerId));
    for (let i = expiringSoon.length - 1; i >= 0; i--) {
      if (departedIds.has(expiringSoon[i].id)) expiringSoon.splice(i, 1);
    }
    ensureCaptain();
  }

  // 4. Mercado: prazos, empréstimos, pré-contratos e propostas por quem está à venda.
  const yoursBefore = new Set((coach.dealDesk?.deals || []).filter((x) => x.state === "yours").map((x) => x.id));
  const marketNews = await runMarketTick(coach);
  for (const n of marketNews) {
    if (n.kind === "proposal") out.stops.push({ kind: "proposal", id: n.prop?.id, playerId: n.prop?.playerId });
  }

  // 5. Mesa de negociação (antes só rodava ao trocar de tela, via syncDesk).
  const desk = advanceDeals(coach, squad);
  if (desk.squadChanged) ensureCaptain();
  for (const deal of coach.dealDesk?.deals || []) {
    if (deal.state === "yours" && !yoursBefore.has(deal.id)) out.stops.push({ kind: "negotiation", id: deal.id });
  }

  // 6. Descanso do dia; no dia do compromisso entra tudo o que falta.
  const restDays = Math.round((parseGameDate(matchDayOf(coach)) - d) / (24 * 60 * 60 * 1000)) + 1;
  recoverOneDay(squad.filter(Boolean), restDays);

  // Elenco antes do coach: quem saiu para "Sem clube" não pode ficar
  // gravado nos dois lugares se o app fechar entre as gravações.
  await saveToLocal();
  await Storage.saveCoachInfo(coach);

  // 7. Inbox do Mercado, dos contratos e da mesa.
  const gameDateLabel = formatGameDateShort(date);
  await postMarketNews(marketNews, coach);
  for (const msg of contracts.messages) await Storage.appendInboxMessage(msg);
  for (const msg of desk.messages) await Storage.appendInboxMessage(msg);

  // 8. Eventos de decisão: vencidos recebem a opção padrão; na virada do mês,
  // oferta do evento do mês (se houver agenda da temporada).
  try {
    const settled = await settleExpiredEvents(coach, date);
    if (settled.length > 0) await Storage.saveCoachInfo(coach);
  } catch (e) {
    console.error("[careerEvents] settleExpiredEvents:", e?.message);
  }
  if (monthsToClose > 0) {
    try {
      const leagueData = await Storage.getLeagueData();
      const offered = await maybeOfferMonthEvent(coach, leagueData, date);
      if (offered) {
        await Storage.saveCoachInfo(coach);
        out.stops.push({ kind: "event", id: offered?.id ?? null, eventId: offered?._eventId ?? null });
      }
    } catch (e) {
      console.error("[careerEvents] maybeOfferMonthEvent:", e?.message);
    }
  }

  // Lista da seleção: aviso e prazo da federação (módulo só carregado com o cargo).
  if (coach.nationalTeam) {
    try {
      const { runNationalListDay } = await import("../international/nationalList.js");
      out.stops.push(...(await runNationalListDay(coach, squad)));
      await Storage.saveCoachInfo(coach);
    } catch (e) {
      console.error("[seleção] lista de convocados:", e?.message);
    }
  }

  // 9. Inbox do fechamento do mês e dos contratos.
  if (monthlyFin) {
    const netSign = monthlyFin.netMonthly >= 0 ? "+" : "-";
    await Storage.appendInboxMessage({
      id: `finance-monthly-${date}`,
      type: "finance",
      category: "finance",
      icon: "landmark",
      color: monthlyFin.netMonthly >= 0 ? "var(--accent)" : "#ff4444",
      title: `Fechamento Mensal: ${netSign}${formatMoney(Math.abs(monthlyFin.netMonthly))}`,
      desc: `Patrocínio/TV: +${formatMoney(monthlyFin.sponsorIncome)} | Folha salarial: -${formatMoney(monthlyFin.payrollExpense)}`,
      longDesc: `Resumo financeiro mensal do clube:<br><br><strong>Patrocínio Máster & Direitos de TV:</strong> +${formatMoney(monthlyFin.sponsorIncome)}<br><strong>Folha Salarial Mensal:</strong> -${formatMoney(monthlyFin.payrollExpense)}<br><strong>Saldo em Caixa Atual:</strong> ${formatMoney(coach.budget)}<br><strong>Verba de Transferências:</strong> ${formatMoney(coach.transferBudget)} <em>(parte do caixa liberada para reforços)</em>`,
      actionLabel: "VER FINANÇAS",
      actionView: "finance",
      savedDate: gameDateLabel,
    });
    if (coach.budget < monthlyFin.lastPayroll * 2) {
      await Storage.appendInboxMessage({
        id: `finance-lowcash-${date}`,
        type: "finance",
        category: "finance",
        icon: "alert-triangle",
        color: "#ff4444",
        title: "Alerta Financeiro: Caixa em Nível Crítico",
        desc: `Saldo atual (${formatMoney(coach.budget)}) cobre menos de 2 meses de salários.`,
        longDesc: `A diretoria alerta que o caixa atual de <strong>${formatMoney(coach.budget)}</strong> está abaixo da margem segura de 2 meses da folha salarial (<strong>${formatMoney(monthlyFin.lastPayroll * 2)}</strong>). Considere negociar atletas para equilibrar as contas.`,
        actionLabel: "IR AO FINANCEIRO",
        actionView: "finance",
        savedDate: gameDateLabel,
      });
    }
  }
  if (expiringSoon.length > 0) {
    await Storage.appendInboxMessage({
      id: `contracts-alert-${date}`,
      type: "contract",
      category: "squad",
      icon: "file-warning",
      color: "var(--warning)",
      title: `Contratos Próximos do Fim (${expiringSoon.length})`,
      desc: expiringSoon.map((x) => `${escapeHtml(x.name)} (${x.months}m)`).join(", "),
      longDesc: `Atenção aos vínculos abaixo que estão na reta final:<br><br>${expiringSoon.map((x) => `• <strong>${escapeHtml(x.name)}</strong>: ${x.months} ${x.months === 1 ? "mês" : "meses"} restantes`).join("<br>")}`,
      actionLabel: "VER ELENCO",
      actionView: "table",
      savedDate: gameDateLabel,
    });
  }
  if (departedByContract.length > 0) {
    await Storage.appendInboxMessage({
      id: `contracts-expired-${date}`,
      type: "contract",
      category: "squad",
      icon: "user-minus",
      color: "var(--danger)",
      title: `Fim de Contrato (${departedByContract.length})`,
      desc: departedByContract.map((p) => escapeHtml(p.name)).join(", "),
      longDesc: `Os vínculos abaixo terminaram e os atletas deixaram o clube sem custo de transferência:<br><br>${departedByContract.map((p) => `• <strong>${escapeHtml(p.name)}</strong>`).join("<br>")}<br><br>Eles ficam por 6 meses na lista <strong>Sem clube</strong> do Mercado.`,
      actionLabel: "VER ELENCO",
      actionView: "table",
      savedDate: gameDateLabel,
    });
  }
  const rolledNow = [...rolledOverContracts.values()].filter((p) => validSquad.includes(p));
  if (rolledNow.length > 0) {
    await Storage.appendInboxMessage({
      id: `contracts-rollover-${date}`,
      type: "contract",
      category: "squad",
      icon: "file-clock",
      color: "var(--warning)",
      title: `Contratos Prorrogados Mês a Mês (${rolledNow.length})`,
      desc: rolledNow.map((p) => escapeHtml(p.name)).join(", "),
      longDesc: `O elenco está no mínimo (11 atletas e 1 goleiro), então estes contratos encerrados foram prorrogados por 1 mês, com salário:<br><br>${rolledNow.map((p) => `• <strong>${escapeHtml(p.name)}</strong>`).join("<br>")}<br><br>Renove o contrato ou contrate reposição: com reposição, eles saem na virada seguinte.`,
      actionLabel: "VER ELENCO",
      actionView: "table",
      savedDate: gameDateLabel,
    });
  }
  return out;
}

/**
 * Avança um dia: vai para amanhã e processa esse dia. Não passa do dia do
 * jogo (lá é preciso jogar). Devolve
 * { advanced, reason?, date, matchDate, isMatchDay, stops }.
 * reason quando não avança: "matchDay" (hoje é dia de jogo), "noCareer" ou "noSquad".
 */
export async function advanceOneDay() {
  const coach = await Storage.getCoachInfo();
  if (!coach?.currentDate) return { advanced: false, reason: "noCareer", date: null, matchDate: null, isMatchDay: false, stops: [] };
  normalizeCoachClock(coach);
  const matchDate = matchDayOf(coach);
  if (coach.currentDate >= matchDate) {
    return { advanced: false, reason: "matchDay", date: coach.currentDate, matchDate, isMatchDay: true, stops: [] };
  }
  // Sem elenco carregado (menu inicial), o Mercado e a mesa veriam um clube vazio.
  if (!squad.some(Boolean)) return { advanced: false, reason: "noSquad", date: coach.currentDate, matchDate, isMatchDay: false, stops: [] };
  coach.currentDate = addDaysISO(coach.currentDate, 1);
  const res = await processDay(coach);
  // processDay só grava quando processa; o dia novo precisa ficar gravado.
  if (!res.processed) await Storage.saveCoachInfo(coach);
  return { advanced: true, date: coach.currentDate, matchDate, isMatchDay: coach.currentDate >= matchDate, stops: res.stops };
}

/**
 * Avança dia a dia até o dia do jogo, parando antes se algo pedir decisão.
 * stopOn: motivos que param (padrão DAY_STOPS; [] = nunca para).
 * Devolve { reason, days, date, matchDate, stops }:
 * reason "matchDay" (chegou ao dia do jogo), um motivo de DAY_STOPS, ou o
 * motivo de advanceOneDay quando nem começou ("noCareer", "noSquad").
 * Mesmo resultado que chamar advanceOneDay várias vezes.
 */
/**
 * O que ainda espera resposta do usuário (negociação na mesa, proposta recebida
 * dentro do prazo): "Ir até o jogo" não passa por cima disso.
 */
export function pendingStops(coach) {
  if (!coach) return [];
  const today = coach.currentDate;
  const deals = pendingDeals(coach).map((d) => ({ kind: "negotiation", id: d.id }));
  // Proposta que já virou negociação na mesa conta uma vez só.
  const onDesk = new Set((coach.dealDesk?.deals || []).map((d) => d.proposalId).filter(Boolean));
  const props = (coach.proposals || [])
    .filter((p) => p && !onDesk.has(p.id) && (!p.deadline || p.deadline >= today))
    .map((p) => ({ kind: "proposal", id: p.id, playerId: p.playerId }));
  // Último dia para enviar os convocados da seleção.
  const nl = coach.nationalTeam ? coach.nationalList : null;
  const list = nl && !nl.sent && !nl.locked && nl.deadline === today ? [{ kind: "nationalList", id: nl.key }] : [];
  return [...deals, ...props, ...list];
}

export async function advanceToMatchDay({ stopOn = DAY_STOPS } = {}) {
  const watch = new Set(Array.isArray(stopOn) ? stopOn : []);
  if (watch.size) {
    const coach = await Storage.getCoachInfo();
    const waiting = pendingStops(coach).filter((s) => watch.has(s.kind));
    if (waiting.length) {
      return { reason: waiting[0].kind, days: 0, date: coach.currentDate, matchDate: coach.matchDate ?? coach.currentDate, stops: waiting, pending: true };
    }
  }
  let days = 0;
  let last = null;
  // Rede de segurança: uma temporada não tem mais que ~2 meses entre compromissos.
  for (let guard = 0; guard < 400; guard++) {
    const r = await advanceOneDay();
    if (!r.advanced) {
      return { reason: r.reason, days, date: r.date, matchDate: r.matchDate, stops: [] };
    }
    days++;
    last = r;
    const hit = r.stops.filter((s) => watch.has(s.kind));
    if (hit.length) return { reason: hit[0].kind, days, date: r.date, matchDate: r.matchDate, stops: hit };
    if (r.isMatchDay) return { reason: "matchDay", days, date: r.date, matchDate: r.matchDate, stops: [] };
  }
  return { reason: "guard", days, date: last?.date ?? null, matchDate: last?.matchDate ?? null, stops: [] };
}

/** Leva hoje até o dia do jogo sem parar (antes de disputar uma partida). */
export function catchUpToMatchDay() {
  return advanceToMatchDay({ stopOn: [] });
}
