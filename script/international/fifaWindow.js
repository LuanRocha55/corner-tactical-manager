// Data FIFA dia a dia (etapa 2 do tempo dia a dia).
//
// Antes a Data FIFA era um clique: uma tela simulava todas as etapas e a data
// pulava de uma vez para o próximo jogo do clube. Agora a janela é uma
// sequência de dias com estado gravado em intlData.fifaWindow:
//
//   { v, id, event, start, end, isTournament, tournamentKind, userNatCode,
//     isFemale, confedView, plan, stepDates, step, history, coachResults,
//     callUps, closed }
//
// - start: dia em que a janela começa (o matchDate que caiu na Data FIFA).
// - end: start + advanceAfterFIFAWindow (o mesmo dia em que o pulo antigo
//   caía, e o dia em que o calendário de clubes projeta o próximo jogo), com o
//   capAtNextSeason de antes quando a temporada do clube já acabou.
// - plan: generateConfederationMatchday com a MESMA semente de antes,
//   careerRNG("intl-matchday", primeiro dia do bloco da Data FIFA, type, kind).
// - stepDates: dia de cada etapa, fixo por modo (FIFA_STEP_GAP), sempre antes
//   de end: etapa i em start + min(i * gap, L - n + i), L = dias da janela e
//   n = etapas. Eliminatórias/amistosos (2 rodadas): dias 0 e 3 (dia 2 se a
//   janela tem 3 dias). Continentais (3 fases): dias 0, 7 e 14. Copa do Mundo
//   (4 fases): dias 0, 5, 10 e 15.
// - step: próxima etapa a disputar. Os jogos de cada etapa usam a semente de
//   antes, rngKey `${start}|${rodada}|${fase}` (o dia de início, não o dia da
//   etapa), então os placares saem iguais aos do fluxo antigo.
// - userNatCode, isFemale, callUps: congelados no dia de início, como o fluxo
//   antigo fazia ao abrir a tela.
//
// coach.matchDate durante a janela = dia da próxima etapa; coach.fifaWindow é
// um resumo síncrono (nome, etapa, dia, end) para Painel, pré-jogo e o
// calendário de clubes, que ancora em end enquanto a janela está aberta.
// Entre as etapas os dias são normais (processDay). O fechamento (histórico,
// campeões, propostas de seleção, retorno dos convocados) acontece ao
// concluir a última etapa, uma vez só, e devolve matchDate = end.
import { Storage } from "../core/appStorage.js";
import { careerRNG, createRNG } from "../core/rng.js";
import { squad, saveToLocal } from "../core/appCore.js";
import { matchDayOf } from "../core/dayClock.js";
import { getFIFAEvent, advanceAfterFIFAWindow, capAtNextSeason } from "../core/fifaCalendar.js";
import { escapeHtml, formatGameDateShort, parseGameDate, toGameDateStr } from "../core/appUtils.js";
import { getNextUserFixture } from "../league/leagueMain.js";
import { CONFEDERATIONS, getNationByCode, resolveNation } from "./nationsData.js";
import { recoverOneDay } from "../core/energy.js";
import { detectClubCallUps, applyInternationalDutyToClubSquad } from "./nationalSquads.js";
import { planSeedDay, settleNationalList } from "./nationalList.js";
import {
  getOrInitInternationalData,
  generateConfederationMatchday,
  simulateNationalMatch,
  recordNationalMatch,
  generateNationalJobOffers,
} from "./internationalEngine.js";

/** Dias entre etapas, por modo do plano. */
export const FIFA_STEP_GAP = Object.freeze({ short: 3, continental: 7, world_cup: 5 });

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const CONFED_KEYS = Object.keys(CONFEDERATIONS);
const addDaysISO = (iso, n) => {
  const d = parseGameDate(iso);
  d.setDate(d.getDate() + n);
  return toGameDateStr(d);
};
const daysBetween = (a, b) => Math.round((parseGameDate(b) - parseGameDate(a)) / DAY_MS);

/** Número de etapas do plano (continental: 3, como a tela antiga). */
export function stepCount(plan) {
  if (plan?.mode === "short") return Array.isArray(plan.rounds) ? plan.rounds.length : 0;
  if (plan?.mode === "world_cup") return Array.isArray(plan.phases) ? plan.phases.length : 0;
  if (plan?.mode === "continental") return 3;
  return 0;
}

/** Índices de rodada/fase da etapa (os mesmos da tela antiga e da semente). */
export function stepIndices(plan, step) {
  return plan?.mode === "short" ? { roundIdx: step, phaseIdx: 0 } : { roundIdx: 0, phaseIdx: step };
}

/** Todos os jogos da etapa (todas as confederações). */
export function stepMatches(plan, step) {
  if (!plan) return [];
  if (plan.mode === "short") return plan.rounds?.[step]?.matches || [];
  if (plan.mode === "world_cup") return plan.phases?.[step]?.matches || [];
  const all = [];
  CONFED_KEYS.forEach((ck) => {
    const phase = plan.confedTournaments?.[ck]?.phases?.[step];
    if (phase && Array.isArray(phase.matches)) phase.matches.forEach((m) => all.push(m));
  });
  return all;
}

/** Monta os confrontos da fase seguinte com os vencedores da etapa (mata-mata). */
export function advanceKnockout(plan, step) {
  const pair = (cur, confed) => {
    const out = [];
    for (let i = 0; i + 1 < cur.matches.length; i += 2) {
      out.push({
        homeCode: cur.matches[i].winnerCode || cur.matches[i].homeCode,
        awayCode: cur.matches[i + 1].winnerCode || cur.matches[i + 1].homeCode,
        confed,
      });
    }
    return out;
  };
  if (plan?.mode === "world_cup") {
    const cur = plan.phases[step];
    const next = plan.phases[step + 1];
    if (cur && next) next.matches = pair(cur, "WORLD");
    return;
  }
  if (plan?.mode === "continental") {
    CONFED_KEYS.forEach((ck) => {
      const t = plan.confedTournaments?.[ck];
      const cur = t?.phases?.[step];
      const next = t?.phases?.[step + 1];
      if (cur && next && Array.isArray(cur.matches) && cur.matches.length > 0) next.matches = pair(cur, ck);
    });
  }
}

/** Título da etapa como a tela mostrava (continental: o torneio da confederação em foco). */
export function stepTitle(win, step) {
  const plan = win?.plan;
  if (!plan) return "";
  if (plan.mode === "short") return plan.rounds?.[step]?.name || "";
  if (plan.mode === "world_cup") return plan.phases?.[step]?.name || "";
  const t = plan.confedTournaments?.[win.confedView] || plan.confedTournaments?.CONMEBOL;
  const phase = t?.phases?.[step];
  return phase ? phase.name : `${t?.title || win.confedView} — Concluído`;
}

/** Nome curto da etapa para botão e Painel: "Rodada 1", "Quartas de Final". */
export function stepShortName(win, step) {
  const plan = win?.plan;
  let name = "";
  if (plan?.mode === "continental") {
    const t = plan.confedTournaments?.[win.confedView] || plan.confedTournaments?.CONMEBOL;
    name = t?.phases?.[step]?.name || `Fase ${step + 1}`;
  } else {
    name = stepTitle(win, step) || `Etapa ${step + 1}`;
  }
  return String(name).split(" — ")[0];
}

/** Dias (a partir de start) das n etapas numa janela de L dias. Ver o topo. */
export function stepOffsets(n, gap, L) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(Math.max(0, Math.min(i * gap, L - n + i)));
  return out;
}

/** A seleção do usuário joga na etapa? */
export function userPlaysStep(win, step) {
  const code = win?.userNatCode;
  if (!code) return false;
  return stepMatches(win.plan, step).some((m) => m.homeCode === code || m.awayCode === code);
}

/** Janela aberta e íntegra em intlData, ou null. */
export function activeFifaWindow(intlData) {
  const w = intlData?.fifaWindow;
  if (!w || w.closed) return null;
  if (!ISO.test(w.start || "") || !ISO.test(w.end || "") || !w.plan || !Array.isArray(w.stepDates)) return null;
  if (!Number.isInteger(w.step) || w.step < 0) return null;
  return w;
}

/** Resumo síncrono da janela gravado no coach (Painel, pré-jogo, calendário). */
export function fifaMarker(win) {
  if (!win || win.closed) return null;
  const n = stepCount(win.plan);
  const step = Math.min(win.step, Math.max(0, n - 1));
  return {
    id: win.id,
    start: win.start,
    end: win.end,
    week: win.event?.week ?? null,
    type: win.event?.type,
    tournamentKind: win.tournamentKind,
    name: win.event?.name || "Data FIFA",
    desc: win.event?.desc || "",
    step: win.step,
    steps: n,
    stepDate: win.stepDates[win.step] ?? null,
    stepName: win.step < n ? stepShortName(win, step) : "Encerramento",
    userPlays: win.step < n ? userPlaysStep(win, win.step) : false,
  };
}

/**
 * Evento de Data FIFA do próximo compromisso: o da janela aberta (mesmo que o
 * dia da etapa já tenha saído da semana FIFA) ou o do calendário.
 */
export function fifaEventOf(coach, calendarType = coach?.calendarType || "europe") {
  const mk = coach?.fifaWindow;
  if (mk && typeof mk === "object" && mk.id && !mk.closed) {
    return {
      week: mk.week,
      type: mk.type,
      tournamentKind: mk.tournamentKind,
      name: mk.name,
      desc: mk.desc,
      window: mk,
    };
  }
  const day = matchDayOf(coach);
  return day ? getFIFAEvent(day, calendarType) : null;
}

/**
 * Rótulo do botão amarelo no dia da Data FIFA: { verb, event, step }.
 * verb "Jogar" quando a seleção do usuário joga a etapa, senão "Simular".
 * Antes de a janela existir (dia de início), a primeira etapa do modo.
 */
export function fifaPlayLabel(coach, ev = fifaEventOf(coach)) {
  if (!ev) return null;
  const mk = ev.window;
  if (mk) return { verb: mk.userPlays ? "Jogar" : "Simular", event: ev.name, step: mk.stepName };
  const kind = ev.tournamentKind || (ev.type === "tournament" ? "continental" : "qualifiers");
  const step = ev.type === "short" ? "Rodada 1" : kind === "world_cup" ? "Oitavas de Final" : "Quartas de Final";
  return { verb: resolveNation(coach?.nationalTeam) ? "Jogar" : "Simular", event: ev.name, step };
}

/** Convocados gravados na janela, ligados aos objetos atuais do elenco. */
export function windowCallUps(win, userSquad = squad) {
  const byId = new Map((userSquad || []).filter(Boolean).map((p) => [p.id, p]));
  return (win?.callUps || [])
    .map((c) => {
      const player = byId.get(c.playerId);
      const nation = getNationByCode(c.nationCode);
      return player && nation ? { player, nation, isStarter: Boolean(c.isStarter), slotPos: c.slotPos || player.aptitude?.[0] || "MC" } : null;
    })
    .filter(Boolean);
}

/**
 * Cria o estado da janela no dia de início (coach.currentDate). Zera
 * coach.weekDayOffset (advanceAfterFIFAWindow), como o pulo antigo.
 */
export async function createFifaWindow({ coach, fifaEvent, intlData, userSquad = squad, league = null }) {
  const start = coach.currentDate;
  const isTournament = fifaEvent.type === "tournament";
  const kind = fifaEvent.tournamentKind || (isTournament ? "continental" : "qualifiers");
  const isFemale = coach.gender === "female";
  const userNation = resolveNation(coach.nationalTeam);
  const userNatCode = userNation?.code || null;

  // A janela começou: sem lista enviada, a federação fecha com a última ou a do auxiliar.
  const list = await settleNationalList(coach, intlData, userSquad, { force: true });
  for (const msg of list.messages) await Storage.appendInboxMessage(msg);

  // Mesma ordem e mesmas sementes da tela antiga.
  const clubCallUps = await detectClubCallUps(userSquad, intlData, isFemale, userNatCode);
  intlData.lastCallUps = clubCallUps.map((c) => ({
    playerId: c.player.id,
    name: c.player.name,
    nationCode: c.nation.code,
    nationName: c.nation.name,
    isStarter: c.isStarter,
    date: start,
  }));
  const plan = generateConfederationMatchday(
    fifaEvent.type,
    kind,
    intlData,
    careerRNG("intl-matchday", planSeedDay(intlData, start, coach.calendarType || "europe"), fifaEvent.type, kind),
  );

  const days = advanceAfterFIFAWindow(coach, isTournament);
  const rawEnd = addDaysISO(start, days);
  const seasonOver = Boolean(league && coach.teamFile && !getNextUserFixture(league, coach.teamFile, coach));
  const end = seasonOver ? capAtNextSeason(start, rawEnd, league, coach) : rawEnd;
  const n = stepCount(plan);
  const L = Math.max(0, daysBetween(start, end));
  const stepDates = stepOffsets(n, FIFA_STEP_GAP[plan.mode] || 3, L).map((o) => addDaysISO(start, o));

  return {
    v: 1,
    id: `${start}|${fifaEvent.type}|${kind}`,
    event: {
      week: fifaEvent.week ?? null,
      type: fifaEvent.type,
      tournamentKind: kind,
      name: fifaEvent.name || "Data FIFA",
      desc: fifaEvent.desc || "",
    },
    start,
    end,
    isTournament,
    tournamentKind: kind,
    userNatCode,
    isFemale,
    confedView: plan.mode === "continental" ? userNation?.confed || (coach.calendarType === "br" ? "CONMEBOL" : "UEFA") : "ALL",
    plan,
    stepDates,
    step: 0,
    history: [],
    coachResults: [],
    callUps: clubCallUps.map((c) => ({ playerId: c.player.id, nationCode: c.nation.code, isStarter: Boolean(c.isStarter), slotPos: c.slotPos })),
    closed: false,
  };
}

/** Coach acompanha a janela: resumo, matchDate = dia da próxima etapa. */
export function syncCoachToWindow(coach, win) {
  if (!coach || !win) return coach;
  coach.fifaWindow = fifaMarker(win);
  coach.weekDayOffset = 0;
  const next = win.stepDates[win.step];
  // Última etapa jogada e fechamento pendente: o compromisso ainda é hoje.
  coach.matchDate = next && next >= coach.currentDate ? next : coach.currentDate;
  return coach;
}

/**
 * Janela aberta (retoma do save) ou criada agora, se fifaEvent veio e hoje é o
 * dia de início. Grava intlData e coach. Devolve { win, intlData, created }.
 */
export async function ensureFifaWindow(coach, fifaEvent = null) {
  const intlData = await getOrInitInternationalData();
  let win = activeFifaWindow(intlData);
  let created = false;
  if (!win) {
    // Resumo velho no coach sem janela gravada: descarta.
    if (coach?.fifaWindow) delete coach.fifaWindow;
    if (!fifaEvent || !coach?.currentDate) return { win: null, intlData, created };
    // Janela já fechada que cobre hoje (o app caiu no meio do fechamento): não
    // cria outra; o clube volta a jogar no fim dela.
    const done = intlData?.fifaWindow;
    if (done?.closed && done.start <= coach.currentDate && coach.currentDate < done.end) {
      coach.weekDayOffset = 0;
      coach.matchDate = done.end;
      await Storage.saveCoachInfo(coach);
      return { win: null, intlData, created };
    }
    const league = await Storage.getLeagueData();
    win = await createFifaWindow({ coach, fifaEvent, intlData, league });
    intlData.fifaWindow = win;
    await Storage.saveInternationalData(intlData);
    created = true;
  }
  syncCoachToWindow(coach, win);
  await Storage.saveCoachInfo(coach);
  return { win, intlData, created };
}

/**
 * Simula a etapa atual (só ela) e registra os resultados no estado da janela.
 * Não grava (ver playFifaStep). Devolve { step, title, results, userMatch,
 * userResult } ou null se não há etapa a jogar. played: placar do jogo que o
 * usuário comandou na partida (nationalMatch.js); sem ele, o jogo é simulado.
 */
export async function runFifaStep(win, intlData, userSquad = squad, played = null) {
  const n = stepCount(win?.plan);
  if (!win || win.closed || win.step >= n) return null;
  const step = win.step;
  const { roundIdx, phaseIdx } = stepIndices(win.plan, step);
  const matches = stepMatches(win.plan, step);
  const title = stepTitle(win, step);
  const date = win.stepDates[step] || win.start;
  const code = win.userNatCode;
  const userMatch = code ? matches.find((m) => m.homeCode === code || m.awayCode === code) || null : null;

  const results = [];
  for (const m of matches) {
    if (played && m === userMatch) {
      const res = recordNationalMatch(m.homeCode, m.awayCode, intlData, played);
      const userIsHome = m.homeCode === code;
      res[userIsHome ? "homeClubStarters" : "awayClubStarters"] = (played.duty || []).map((r) => r.id);
      res[userIsHome ? "awayClubStarters" : "homeClubStarters"] = played.oppClubStarters || [];
      results.push({ m, res });
      continue;
    }
    const res = await simulateNationalMatch(m.homeCode, m.awayCode, userSquad, intlData, {
      isFemale: win.isFemale,
      allowPenalties: win.isTournament,
      userNationalTeam: code,
      // Semente de antes: dia de início da janela, não o dia da etapa.
      rngKey: `${win.start}|${roundIdx}|${phaseIdx}`,
    });
    results.push({ m, res });
  }

  for (const { m, res } of results) {
    m.played = true;
    m.score = res;
    m.winnerCode = res.winnerCode;
    win.history.push({
      phaseName: title,
      homeCode: m.homeCode,
      awayCode: m.awayCode,
      home: res.homeName,
      away: res.awayName,
      homeScore: res.homeScore,
      awayScore: res.awayScore,
      confed: m.confed,
      date,
      scoreText: `${res.homeScore} x ${res.awayScore}` + (res.penalties ? ` (Pen: ${res.penalties.home}-${res.penalties.away})` : ""),
    });
  }

  let userResult = null;
  if (userMatch) {
    const res = results.find((x) => x.m === userMatch).res;
    const isHome = userMatch.homeCode === code;
    const myG = isHome ? res.homeScore : res.awayScore;
    const oppG = isHome ? res.awayScore : res.homeScore;
    userResult = {
      home: res.homeName,
      away: res.awayName,
      oppTeam: isHome ? res.awayName : res.homeName,
      isHome,
      userScore: myG,
      oppScore: oppG,
      score: `${myG} x ${oppG}`,
      result: res.winnerCode === code ? "V" : res.winnerCode === null ? "E" : "D",
      date,
    };
    win.coachResults.push(userResult);
    if (played?.duty) recordDuty(win, code, step, date, played.duty);
  }

  if (win.isTournament && step + 1 < n) advanceKnockout(win.plan, step);
  win.step = step + 1;
  return { step, title, results, userMatch, userResult };
}

/**
 * Guarda na janela o que cada convocado fez na partida comandada pelo usuário.
 * duty.games conta os jogos: o fechamento só usa isto se todos foram jogados.
 */
function recordDuty(win, code, step, date, list) {
  if (win.duty?.code !== code) win.duty = { code, games: 0, players: {} };
  win.duty.games++;
  for (const r of list) {
    const d = (win.duty.players[r.id] ||= { games: 0, goals: 0, assists: 0, sumRatings: 0 });
    d.games++;
    d.goals += r.goals || 0;
    d.assists += r.assists || 0;
    d.sumRatings += Number(r.rating) || 6;
    d.fitness = Number.isFinite(Number(r.fitness)) ? Math.round(Number(r.fitness)) : 75;
    d.step = step;
    if (r.injured) d.injuredOn = date;
  }
}

/** Simula a etapa e grava janela (com o ranking) e coach. */
export async function playFifaStep(win, intlData, userSquad = squad, played = null) {
  // Falha ao gravar: volta a janela e o ranking ao estado de antes, para o
  // "Tente de novo" repetir a mesma etapa em vez de simular a seguinte.
  const snapWin = JSON.stringify(win);
  const snapIntl = JSON.stringify(intlData);
  let out;
  try {
    out = await runFifaStep(win, intlData, userSquad, played);
    if (!out) return null;
    await Storage.saveInternationalData(intlData);
  } catch (err) {
    const same = intlData.fifaWindow === win;
    restoreInto(intlData, snapIntl);
    restoreInto(win, snapWin);
    if (same) intlData.fifaWindow = win;
    throw err;
  }
  const coach = await Storage.getCoachInfo();
  if (coach) {
    syncCoachToWindow(coach, win);
    await Storage.saveCoachInfo(coach);
  }
  return out;
}

function restoreInto(obj, json) {
  Object.keys(obj).forEach((k) => delete obj[k]);
  Object.assign(obj, JSON.parse(json));
}

/** Todas as etapas foram jogadas e falta fechar. */
export function windowReadyToClose(win) {
  return Boolean(win && !win.closed && !win.closing && win.step >= stepCount(win.plan));
}

/**
 * Fechamento da janela, uma vez só (depois da última etapa): resultados e
 * campeões no histórico, propostas de seleção, retorno dos convocados ao
 * clube, mensagem "Retorno Data FIFA". matchDate volta a ser o próximo jogo do
 * clube (end). Os dias já foram processados um a um: nada de pulo de data.
 * Devolve { dutyReport, event } ou null se já fechou ou falta etapa.
 */
export async function closeFifaWindow(win, intlData, userSquad = squad) {
  if (!windowReadyToClose(win)) return null;
  // Marca síncrona: um segundo clique em "Concluir" não fecha de novo.
  win.closing = true;
  try {
    return await closeWindowOnce(win, intlData, userSquad);
  } finally {
    delete win.closing;
  }
}

/** Jogos da janela com quem começou em campo; null em janela aberta por versão antiga. */
function windowScores(win) {
  const all = Array.from({ length: stepCount(win.plan) }, (_, i) => stepMatches(win.plan, i)).flat();
  return all.every((m) => m.score?.homeClubStarters && m.score?.awayClubStarters) ? all : null;
}

async function closeWindowOnce(win, intlData, userSquad) {
  // Falha ao gravar: tudo volta, para a nova tentativa não somar jogos e gols em dobro.
  const players = (userSquad || []).filter(Boolean);
  const snapPlayers = players.map((p) => JSON.stringify(p));
  const snapWin = JSON.stringify(win);
  const snapIntl = JSON.stringify(intlData);
  const sameWin = intlData.fifaWindow === win;
  const coach = (await Storage.getCoachInfo()) || {};
  const today = coach.currentDate || win.end;
  const plan = win.plan;
  const yearNum = parseInt(String(win.start).split("-")[0], 10);

  intlData.recentResults = [
    ...(intlData.recentResults || []),
    ...win.history.map((item) => ({
      phaseName: item.phaseName,
      homeCode: item.homeCode,
      awayCode: item.awayCode,
      homeName: item.home,
      awayName: item.away,
      homeScore: item.homeScore,
      awayScore: item.awayScore,
      confed: item.confed,
      date: item.date || win.start,
    })),
  ].slice(-60);

  if (!Array.isArray(intlData.history)) intlData.history = [];
  const champion = (fm, title, confed) => {
    if (!fm?.winnerCode) return;
    const runnerCode = fm.winnerCode === fm.homeCode ? fm.awayCode : fm.homeCode;
    intlData.history.unshift({
      year: yearNum,
      title,
      confed,
      championCode: fm.winnerCode,
      championName: getNationByCode(fm.winnerCode)?.name || fm.winnerCode,
      runnerUpCode: runnerCode,
      runnerUpName: getNationByCode(runnerCode)?.name || runnerCode,
    });
  };
  if (win.isTournament && plan.mode === "world_cup") {
    champion(plan.phases[plan.phases.length - 1]?.matches?.[0], win.event.name, "WORLD");
  } else if (win.isTournament && plan.mode === "continental") {
    CONFED_KEYS.forEach((ck) => {
      const t = plan.confedTournaments[ck];
      champion(t?.phases?.[t.phases.length - 1]?.matches?.[0], t?.title, ck);
    });
  }
  intlData.history = intlData.history.slice(0, 40);

  const messages = [];
  // Técnico de seleção hoje (pode ter aceitado ou saído no meio da janela).
  if (!coach.nationalTeam) {
    // Semente de antes: o dia de início da janela.
    intlData.jobOffers = generateNationalJobOffers({ ...coach, currentDate: win.start }, userSquad, intlData);
    if (intlData.jobOffers.length > 0 && createRNG(`${win.start || "fifa"}-offers`).next() < 0.5) {
      const topOffer = intlData.jobOffers[0];
      messages.push({
        id: `nat-offer-${topOffer.code}-${win.start}`,
        type: "info",
        category: "match",
        icon: "globe",
        color: "var(--accent)",
        title: `Convite de Seleção: ${topOffer.name}`,
        desc: `A federação da ${topOffer.name} demonstrou interesse no seu trabalho para o próximo ciclo.`,
        longDesc: `Após acompanhar seu desempenho no clube, federações internacionais entraram em contato — entre elas a seleção <strong>${escapeHtml(topOffer.name)}</strong> (${CONFEDERATIONS[topOffer.confed]?.shortName || topOffer.confed}).<br><br>Confira as propostas em <strong>Seleções</strong>, na aba <strong>Propostas</strong>. Elas valem até a próxima Data FIFA.`,
        actionLabel: "VER PROPOSTAS",
        actionView: "international",
        savedDate: formatGameDateShort(today),
      });
    }
  }

  // Impacto real da Data FIFA sobre o elenco do clube.
  const dutyReport = applyInternationalDutyToClubSquad(userSquad, windowCallUps(win, userSquad), {
    isTournament: win.isTournament,
    rngKey: win.start,
    // Save do meio da janela com etapa simulada: sem todos os jogos, vale o sorteio.
    duty: win.duty && win.duty.games === win.coachResults.length ? win.duty : null,
    steps: win.step,
    matches: windowScores(win),
  });

  // Jogos da seleção ficam no histórico dela: o do clube não mistura os dois.
  intlData.coachHistory = [
    ...(intlData.coachHistory || []),
    ...win.coachResults.map((cr) => ({ ...cr, code: win.userNatCode, event: win.event.name })),
  ].slice(-60);

  // Fecha antes de gravar: a janela fechada não roda de novo. Se o app cair
  // entre as gravações, ensureFifaWindow não recria a janela fechada.
  win.closed = true;
  intlData.fifaWindow = { v: 1, id: win.id, start: win.start, end: win.end, closed: true, closedOn: today };
  delete coach.fifaWindow;
  coach.weekDayOffset = 0;
  coach.matchDate = win.end > today ? win.end : today;
  coach.trainingUsed = false;
  // Próximo jogo hoje mesmo: não há dia de descanso pela frente.
  if (coach.matchDate === today) recoverOneDay(userSquad, 1);
  try {
    await Storage.saveInternationalData(intlData);
  } catch (err) {
    players.forEach((p, i) => restoreInto(p, snapPlayers[i]));
    restoreInto(intlData, snapIntl);
    restoreInto(win, snapWin);
    if (sameWin) intlData.fifaWindow = win;
    throw err;
  }
  await Storage.saveCoachInfo(coach);
  await saveToLocal();

  for (const msg of messages) await Storage.appendInboxMessage(msg);
  const dutyLines =
    dutyReport.length > 0
      ? dutyReport
          .map((r) => {
            const injTxt = r.injured ? ` • <span style="color:#ff5555;">Lesão na seleção!</span>` : "";
            const statTxt = r.gamesPlayed > 0 ? `${r.gamesPlayed} jogo(s)${r.goals ? `, ${r.goals} gol(s)` : ""}` : "Não entrou em campo (viagem)";
            return `<li><strong>${escapeHtml(r.name)}</strong> (${escapeHtml(r.nationName)}): ${statTxt} • Energia no próximo jogo: <strong>${r.fitnessAfter}%</strong>${injTxt}</li>`;
          })
          .join("")
      : `<li>Nenhum atleta do clube convocado — todo o elenco recuperou energia para 100%.</li>`;
  await Storage.appendInboxMessage({
    id: `fifa-return-${win.end}`,
    type: dutyReport.some((r) => r.injured) ? "warning" : "info",
    category: "squad",
    icon: "globe",
    color: "var(--accent)",
    title: `Retorno Data FIFA: ${win.event.name}`,
    desc:
      dutyReport.length > 0
        ? `${dutyReport.length} convocado(s) retornaram ao clube após compromissos internacionais.`
        : "Janela internacional encerrada sem convocados do clube — elenco 100% recuperado.",
    longDesc: `Confira o relatório físico do departamento médico após o fim de <strong>${escapeHtml(win.event.name)}</strong>:<ul style="margin:8px 0 0 18px;padding:0;line-height:1.55;">${dutyLines}</ul>`,
    actionLabel: "VER ELENCO",
    actionView: "table",
    savedDate: formatGameDateShort(today),
  });

  return { dutyReport, event: win.event };
}
