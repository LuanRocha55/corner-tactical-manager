// Data FIFA dia a dia (etapa 2 do tempo dia a dia): a janela vira uma
// sequência de dias com estado gravado (script/international/fifaWindow.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
// Mesmo ambiente da impressão digital: DOM falso, Storage em memória e fetch de data/.
import "./fingerprint_424242.mjs";

// O pool das seleções vem do all_players.csv da raiz, como no app.
const appFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (/all_players\.csv$/.test(String(url))) {
    const body = fs.readFileSync(path.join(process.cwd(), "all_players.csv"), "utf8");
    return { ok: true, status: 200, text: async () => body };
  }
  return appFetch(url, opts);
};

const appCore = await import("../script/core/appCore.js");
const { setCareerSeed, careerRNG } = await import("../script/core/rng.js");
const { Storage } = await import("../script/core/appStorage.js");
const clock = await import("../script/core/dayClock.js");
const { getFIFAEvent, advanceAfterFIFAWindow } = await import("../script/core/fifaCalendar.js");
const { createNewLeague, getNextUserFixture, buildUserSeasonSchedule } = await import("../script/league/leagueCore.js");
const engine = await import("../script/international/internationalEngine.js");
const { resolveNation, CONFEDERATIONS } = await import("../script/international/nationsData.js");
const fw = await import("../script/international/fifaWindow.js");

const SEED = 424242;
const rootDir = process.cwd();
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const reload = (v) => JSON.parse(JSON.stringify(v));

/** Primeiro dia de uma Data FIFA do tipo pedido a partir de `from`. */
function firstFifaDay(from, type, cal = "br") {
  for (let i = 0, iso = from; i < 400; i++, iso = addDays(iso, 1)) {
    const ev = getFIFAEvent(iso, cal);
    if (ev && ev.type === type && !getFIFAEvent(addDays(iso, -1), cal)) return { iso, ev };
  }
  throw new Error(`sem Data FIFA ${type} depois de ${from}`);
}

let leagueReady = null;
async function setup(coachFields = {}) {
  await Storage.clearAll();
  const vasco = JSON.parse(fs.readFileSync(path.join(rootDir, "data/teams/vascodagama.json"), "utf8"));
  appCore.squad.length = 0;
  appCore.squad.push(...structuredClone(vasco.squad));
  await Storage.saveCoachInfo({
    name: "Data FIFA", teamFile: "vascodagama.json", teamName: "Vasco da Gama",
    specialty: "4-3-3", playstyle: "possession", startDate: "1/1/2026",
    budget: 20000000, calendarType: "br", careerSeed: SEED, archivedNews: [], proposals: [],
    boardConfidence: 50, crowdConfidence: 50, seasonObjectives: [],
    events: { pending: null, history: [], seasonAgenda: [], rngSeed: 0, season: null }, careerSchema: 2,
    weekDayOffset: 0,
    ...coachFields,
  });
  setCareerSeed(SEED);
  await Storage.setCurrentTeamFile("vascodagama.json");
  await Storage.setCurrentFormation("4-3-3");
  await Storage.saveSquad(appCore.squad);
  // A liga é a mesma em todos os testes: cria uma vez e regrava uma cópia.
  if (!leagueReady) {
    await createNewLeague("br");
    leagueReady = reload(await Storage.getLeagueData());
  } else {
    await Storage.saveLeagueData(reload(leagueReady));
  }
}

/** Fluxo antigo (uma tela, todas as etapas de uma vez), copiado do simCore antigo. */
async function oldFlow(intlData, coach, ev) {
  const isTournament = ev.type === "tournament";
  const kind = ev.tournamentKind || (isTournament ? "continental" : "qualifiers");
  const userNatCode = resolveNation(coach.nationalTeam)?.code || null;
  const plan = engine.generateConfederationMatchday(ev.type, kind, intlData, careerRNG("intl-matchday", coach.currentDate, ev.type, kind));
  const confedKeys = Object.keys(CONFEDERATIONS);
  const maxPhases = plan.mode === "world_cup" ? plan.phases.length : plan.mode === "continental" ? 3 : 0;
  let r = 0;
  let p = 0;
  const scores = [];
  for (;;) {
    let matches;
    if (plan.mode === "short") matches = plan.rounds[r]?.matches || [];
    else if (plan.mode === "world_cup") matches = plan.phases[p]?.matches || [];
    else {
      matches = [];
      confedKeys.forEach((ck) => (plan.confedTournaments[ck]?.phases?.[p]?.matches || []).forEach((m) => matches.push(m)));
    }
    const results = [];
    for (const m of matches) {
      const res = await engine.simulateNationalMatch(m.homeCode, m.awayCode, appCore.squad, intlData, {
        isFemale: false, allowPenalties: isTournament, userNationalTeam: userNatCode, rngKey: `${coach.currentDate}|${r}|${p}`,
      });
      results.push({ m, res });
    }
    for (const { m, res } of results) {
      m.played = true;
      m.score = res;
      m.winnerCode = res.winnerCode;
      scores.push(`${m.homeCode} ${res.homeScore}x${res.awayScore} ${m.awayCode}${res.penalties ? ` p${res.penalties.home}-${res.penalties.away}` : ""}`);
    }
    const more = plan.mode === "short" ? r < plan.rounds.length - 1 : p < maxPhases - 1;
    if (!more) break;
    if (!isTournament) {
      r++;
      continue;
    }
    const pairUp = (cur, confed) => {
      const out = [];
      for (let i = 0; i + 1 < cur.matches.length; i += 2) {
        out.push({ homeCode: cur.matches[i].winnerCode || cur.matches[i].homeCode, awayCode: cur.matches[i + 1].winnerCode || cur.matches[i + 1].homeCode, confed });
      }
      return out;
    };
    if (plan.mode === "world_cup") {
      if (plan.phases[p] && plan.phases[p + 1]) plan.phases[p + 1].matches = pairUp(plan.phases[p], "WORLD");
    } else {
      confedKeys.forEach((ck) => {
        const t = plan.confedTournaments[ck];
        const cur = t?.phases?.[p];
        const next = t?.phases?.[p + 1];
        if (cur && next && cur.matches.length > 0) next.matches = pairUp(cur, ck);
      });
    }
    p++;
  }
  return { scores, rankings: intlData.rankings };
}

const scoresOf = (win) => win.history.map((h) => {
  return `${h.homeCode} ${h.homeScore}x${h.awayScore} ${h.awayCode}`;
});
const fullScores = (win) => {
  const out = [];
  for (let s = 0; s < fw.stepCount(win.plan); s++) {
    for (const m of fw.stepMatches(win.plan, s)) {
      const res = m.score;
      out.push(`${m.homeCode} ${res.homeScore}x${res.awayScore} ${m.awayCode}${res.penalties ? ` p${res.penalties.home}-${res.penalties.away}` : ""}`);
    }
  }
  return out;
};

test("dias das etapas: fixos por modo e sempre antes do fim da janela", () => {
  assert.deepEqual(fw.stepOffsets(2, fw.FIFA_STEP_GAP.short, 7), [0, 3]);
  assert.deepEqual(fw.stepOffsets(2, fw.FIFA_STEP_GAP.short, 3), [0, 2]);
  assert.deepEqual(fw.stepOffsets(3, fw.FIFA_STEP_GAP.continental, 17), [0, 7, 14]);
  assert.deepEqual(fw.stepOffsets(3, fw.FIFA_STEP_GAP.continental, 21), [0, 7, 14]);
  assert.deepEqual(fw.stepOffsets(4, fw.FIFA_STEP_GAP.world_cup, 17), [0, 5, 10, 15]);
  // Janela cortada pela virada de temporada: tudo no dia de início.
  assert.deepEqual(fw.stepOffsets(2, 3, 0), [0, 0]);
  for (let L = 3; L <= 9; L++) assert.ok(fw.stepOffsets(2, 3, L).every((o) => o < L));
  for (let L = 17; L <= 23; L++) {
    assert.ok(fw.stepOffsets(3, 7, L).every((o) => o < L));
    assert.ok(fw.stepOffsets(4, 5, L).every((o) => o < L));
  }
});

async function shortWindowFlow(offset) {
  const { iso: start, ev } = firstFifaDay("2026-01-01", "short");
  await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, lastClosedMonthIdx: 2026 * 12 + Number(start.slice(5, 7)) - 1, weekDayOffset: offset });
  const league = await Storage.getLeagueData();
  const coach0 = await Storage.getCoachInfo();
  // O que o pulo antigo dava: hoje + advanceAfterFIFAWindow, e o calendário projetava o jogo lá.
  const oldEnd = addDays(start, advanceAfterFIFAWindow({ weekDayOffset: offset }, false));
  const nextBefore = getNextUserFixture(league, "vascodagama.json", coach0).dateISO;
  // O calendário projeta o jogo depois da janela (e de outra, se o pulo cair de novo numa semana FIFA).
  assert.ok(nextBefore >= oldEnd, "o calendário de clubes pula a janela");

  // Referência: fluxo antigo com a mesma semente, num intlData separado.
  const intl0 = await engine.getOrInitInternationalData();
  const ref = await oldFlow(reload(intl0), { ...coach0 }, ev);

  // Dia de início: cria e grava a janela.
  const { win, created } = await fw.ensureFifaWindow(coach0, ev);
  assert.equal(created, true);
  const expectedPlan = engine.generateConfederationMatchday(ev.type, ev.tournamentKind, reload(intl0), careerRNG("intl-matchday", start, ev.type, ev.tournamentKind));
  assert.deepEqual(reload(win.plan), reload(expectedPlan), "plano com a semente de antes");
  assert.equal(win.start, start);
  assert.equal(win.end, oldEnd);
  const L = Math.round((Date.parse(oldEnd) - Date.parse(start)) / 864e5);
  assert.deepEqual(win.stepDates, fw.stepOffsets(2, 3, L).map((o) => addDays(start, o)));
  let coach = await Storage.getCoachInfo();
  assert.equal(coach.matchDate, start);
  assert.equal(coach.weekDayOffset, 0);
  assert.equal(coach.fifaWindow.stepName, "Rodada 1");
  assert.equal((await Storage.getInternationalData()).fifaWindow.id, win.id, "estado gravado");
  assert.deepEqual(fw.fifaPlayLabel(coach), { verb: "Simular", event: ev.name, step: "Rodada 1" });
  assert.equal(getNextUserFixture(league, "vascodagama.json", coach).dateISO, nextBefore, "durante a janela");

  // Etapa 1 no dia de início.
  const intl = await Storage.getInternationalData();
  const s1 = await fw.playFifaStep(fw.activeFifaWindow(intl), intl);
  assert.equal(s1.step, 0);
  coach = await Storage.getCoachInfo();
  assert.equal(coach.matchDate, win.stepDates[1], "próximo compromisso: a etapa 2");
  assert.equal(coach.fifaWindow.stepName, "Rodada 2");
  assert.equal(getNextUserFixture(league, "vascodagama.json", coach).dateISO, nextBefore);

  // Dias normais até a etapa 2: cada dia processado uma vez.
  const seen = [];
  for (let r = await clock.advanceOneDay(); r.advanced; r = await clock.advanceOneDay()) {
    const c = await Storage.getCoachInfo();
    assert.equal(c.lastProcessedDate, c.currentDate);
    assert.equal((await clock.processDay(c)).processed, false, "o mesmo dia não processa de novo");
    seen.push(c.currentDate);
    if (r.isMatchDay) break;
  }
  const gap = Math.round((Date.parse(win.stepDates[1]) - Date.parse(start)) / 864e5);
  assert.deepEqual(seen, Array.from({ length: gap }, (_, i) => addDays(start, i + 1)), "um a um até a etapa 2");
  assert.equal((await clock.advanceOneDay()).reason, "matchDay", "não passa da etapa");

  // Save no meio da janela: abrir de novo continua no mesmo ponto.
  await Storage.saveInternationalData(reload(await Storage.getInternationalData()));
  await Storage.saveCoachInfo(reload(await Storage.getCoachInfo()));
  const resumed = await fw.ensureFifaWindow(await Storage.getCoachInfo(), null);
  assert.equal(resumed.created, false);
  assert.equal(resumed.win.step, 1);
  const s2 = await fw.playFifaStep(resumed.win, resumed.intlData);
  assert.equal(s2.step, 1);
  assert.equal(fw.windowReadyToClose(resumed.win), true);
  coach = await Storage.getCoachInfo();
  assert.equal(coach.matchDate, coach.currentDate, "fechamento pendente: ainda é o dia");

  // Resultados iguais aos do fluxo antigo, e o ranking também.
  assert.deepEqual(fullScores(resumed.win), ref.scores);
  assert.deepEqual(scoresOf(resumed.win), ref.scores.map((s) => s.replace(/ p\d-\d$/, "")));
  assert.deepEqual(reload(resumed.intlData.rankings), reload(ref.rankings));

  // Fechamento: uma vez só.
  const inboxBefore = (await Storage.getInbox()).length;
  const closed = await fw.closeFifaWindow(resumed.win, resumed.intlData);
  assert.ok(closed);
  assert.equal(await fw.closeFifaWindow(resumed.win, resumed.intlData), null);
  const intlAfter = await Storage.getInternationalData();
  assert.equal(intlAfter.fifaWindow.closed, true);
  assert.equal(fw.activeFifaWindow(intlAfter), null);
  assert.equal((await fw.ensureFifaWindow(await Storage.getCoachInfo(), null)).win, null, "janela fechada não volta");
  const returns = (await Storage.getInbox()).filter((m) => String(m.id).startsWith("fifa-return-"));
  assert.equal(returns.length, 1);
  assert.ok((await Storage.getInbox()).length >= inboxBefore + 1);
  assert.ok(intlAfter.recentResults.length > 0);
  coach = await Storage.getCoachInfo();
  assert.equal(coach.matchDate, oldEnd, "volta o jogo do clube");
  assert.equal(coach.fifaWindow, undefined);

  // Até o jogo do clube: mesma data que o pulo antigo dava.
  const go = await clock.advanceToMatchDay({ stopOn: [] });
  assert.equal(go.reason, "matchDay");
  coach = await Storage.getCoachInfo();
  assert.equal(coach.currentDate, oldEnd);
  assert.equal(getNextUserFixture(await Storage.getLeagueData(), "vascodagama.json", coach).dateISO, nextBefore, "o mesmo jogo do clube que o pulo antigo dava");
  // Pulo que cai de novo numa semana FIFA abre outra janela, como antes.
  assert.deepEqual(fw.fifaEventOf(coach), getFIFAEvent(oldEnd, "br"));
  return { oldEnd, nextBefore };
}

test("Eliminatórias dia a dia: semente, dias, processamento, fechamento e próximo jogo do clube", async () => {
  // Semana fechada: o clube volta a jogar no fim da janela.
  const a = await shortWindowFlow(0);
  assert.equal(a.nextBefore, a.oldEnd);
  // Meio de semana: o pulo cai de novo na semana FIFA e outra janela abre, como antes.
  const b = await shortWindowFlow(2);
  assert.ok(b.nextBefore > b.oldEnd);
});

test("Copa do Mundo e Copas Continentais: fases nos dias previstos e placares iguais ao fluxo antigo", async () => {
  for (const [from, kind, gaps] of [["2026-01-01", "world_cup", [0, 5, 10, 15]], ["2028-01-01", "continental", [0, 7, 14]]]) {
    const { iso: start, ev } = firstFifaDay(from, "tournament");
    assert.equal(ev.tournamentKind, kind);
    await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, lastClosedMonthIdx: Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7)) - 1 });
    const coach0 = await Storage.getCoachInfo();
    const intl0 = await engine.getOrInitInternationalData();
    const ref = await oldFlow(reload(intl0), { ...coach0 }, ev);
    const { win, intlData } = await fw.ensureFifaWindow(coach0, ev);
    assert.equal(win.end, addDays(start, advanceAfterFIFAWindow({ weekDayOffset: 0 }, true)));
    assert.deepEqual(win.stepDates, gaps.map((g) => addDays(start, g)), kind);
    assert.ok(win.stepDates.every((d) => d < win.end));
    for (let s = 0; s < fw.stepCount(win.plan); s++) {
      assert.equal((await Storage.getCoachInfo()).matchDate, win.stepDates[s], `${kind}: etapa ${s + 1}`);
      await fw.playFifaStep(win, intlData);
    }
    assert.deepEqual(fullScores(win), ref.scores, kind);
    const closed = await fw.closeFifaWindow(win, intlData);
    assert.ok(closed);
    const hist = (await Storage.getInternationalData()).history;
    assert.ok(hist.length >= 1, `${kind}: campeão no histórico`);
    assert.equal((await Storage.getCoachInfo()).matchDate, win.end);
  }
});

test("técnico de seleção: botão Jogar na etapa em que a seleção joga", async () => {
  const { iso: start, ev } = firstFifaDay("2026-01-01", "short");
  await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, nationalTeam: "BRA" });
  const coach = await Storage.getCoachInfo();
  assert.equal(fw.fifaPlayLabel(coach).verb, "Jogar", "antes de a janela existir");
  const { win } = await fw.ensureFifaWindow(coach, ev);
  assert.equal(win.userNatCode, "BRA");
  const saved = await Storage.getCoachInfo();
  assert.equal(saved.fifaWindow.userPlays, fw.userPlaysStep(win, 0));
  assert.equal(fw.fifaPlayLabel(saved).verb, saved.fifaWindow.userPlays ? "Jogar" : "Simular");
});

test("save antigo no dia de início abre normal e cria a janela; resumo solto no coach é descartado", async () => {
  const { iso: start, ev } = firstFifaDay("2026-01-01", "short");
  // Save antigo: sem matchDate, sem fifaWindow (nem no coach, nem em intlData).
  await setup({ currentDate: start });
  let coach = await Storage.getCoachInfo();
  clock.normalizeCoachClock(coach);
  assert.equal(coach.matchDate, start);
  assert.equal(fw.fifaEventOf(coach).name, ev.name);
  assert.equal(fw.activeFifaWindow(await Storage.getInternationalData()), null);
  const { created } = await fw.ensureFifaWindow(coach, ev);
  assert.equal(created, true);

  // Resumo no coach sem janela gravada (intlData perdido): some.
  await setup({ currentDate: start, matchDate: start, fifaWindow: { id: "x", start, end: addDays(start, 7), name: "?" } });
  coach = await Storage.getCoachInfo();
  const r = await fw.ensureFifaWindow(coach, null);
  assert.equal(r.win, null);
  assert.equal(coach.fifaWindow, undefined);
});

test("calendário ancora no fim da janela aberta e o evento vem da janela mesmo fora da semana FIFA", async () => {
  const { iso: start } = firstFifaDay("2026-01-01", "short");
  await setup({ currentDate: start, matchDate: start });
  const league = await Storage.getLeagueData();
  const end = addDays(start, 7);
  const later = addDays(start, 6);
  const marker = { id: "w", start, end, name: "Eliminatórias", type: "short", tournamentKind: "qualifiers", step: 1, steps: 2, stepDate: later, stepName: "Rodada 2", userPlays: false };
  const c = { currentDate: later, matchDate: later, weekDayOffset: 0, calendarType: "br", fifaWindow: marker };
  assert.equal(getNextUserFixture(league, "vascodagama.json", c).dateISO, end);
  const sched = buildUserSeasonSchedule(league, "vascodagama.json", { ...c, fifaWindow: undefined, matchDate: end, currentDate: end });
  assert.equal(sched.find((x) => !x.played).dateISO, end);
  assert.equal(fw.fifaEventOf(c).name, "Eliminatórias");
  assert.deepEqual(fw.fifaPlayLabel(c), { verb: "Simular", event: "Eliminatórias", step: "Rodada 2" });
});

// Tela da Data FIFA no DOM falso: cada clique em Jogar abre só a etapa do dia.
const findBtn = (node, re) => {
  for (const c of node?._children || []) {
    if (c.tagName === "BUTTON" && re.test(c.innerText || c.innerHTML || "")) return c;
    const r = findBtn(c, re);
    if (r) return r;
  }
  return null;
};
function patchDom() {
  document.body._children.length = 0;
  const append = document.body.appendChild.bind(document.body);
  document.body.appendChild = (ch) => {
    ch.remove = () => {
      const i = document.body._children.indexOf(ch);
      if (i >= 0) document.body._children.splice(i, 1);
    };
    return append(ch);
  };
}

/** Joga a partida da seleção inteira e aperta "Finalizar e Salvar". */
async function playNational(sim, nm, win, intlData) {
  const national = await nm.buildNationalMatch(win, intlData, appCore.squad);
  const game = await sim.openMatchSimulation({ national, seed: national.seed, fastDelays: true });
  for (let i = 0; i < 130 && !game.getSnapshot().isMatchEnded; i++) await game.stepMinute();
  const snap = game.getSnapshot();
  await document.getElementById("startSimBtn").onclick();
  return { national, snap, game };
}

test("tela: espectador e técnico de seleção jogam uma etapa por dia e fecham uma vez", async () => {
  patchDom();
  const sim = await import("../script/simulation/simCore.js");
  const nm = await import("../script/international/nationalMatch.js");
  for (const nationalTeam of [null, "BRA"]) {
    const { iso: start } = firstFifaDay("2026-01-01", "short");
    await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, nationalTeam });
    // Espectador simula na tela da etapa; técnico joga a partida e vê os outros jogos nela.
    const playStep = async (step) => {
      await sim.openMatchSimulation();
      if (!nationalTeam) {
        await findBtn(document.body._children[0], /Simular Confrontos/).onclick();
        return document.body._children[0];
      }
      assert.equal(document.body._children.length, 0, "a sua seleção joga: pré-jogo do clube, sem a tela da etapa");
      const intlData = await Storage.getInternationalData();
      await playNational(sim, nm, intlData.fifaWindow, intlData);
      await sim.openFIFAMatchSimulation(intlData.fifaWindow.event, null, { resultsStep: step });
      return document.body._children[0];
    };
    let ov = await playStep(0);
    const next = findBtn(ov, /Próxima etapa em/);
    assert.ok(next, "etapa 1 termina no dia; a próxima é outro dia");
    await next.onclick();
    assert.equal(document.body._children.length, 0, "tela fechada");
    const c1 = await Storage.getCoachInfo();
    assert.equal(c1.currentDate, start);
    assert.equal(c1.matchDate, addDays(start, 3));
    // Jogar antes do dia da etapa leva o dia até ela (como no jogo do clube).
    ov = await playStep(1);
    assert.equal((await Storage.getCoachInfo()).currentDate, addDays(start, 3));
    await findBtn(ov, /Concluir/).onclick();
    const c2 = await Storage.getCoachInfo();
    assert.equal(c2.fifaWindow, undefined);
    assert.equal(c2.matchDate, addDays(start, 7));
    assert.equal((await Storage.getInbox()).filter((m) => /^fifa-return-/.test(m.id)).length, 1);
    const fifaGames = ((await Storage.getMatchHistory()) || []).filter((h) => h.compType === "fifa");
    assert.equal(fifaGames.length, 0, "jogos da seleção não entram no histórico do clube");
    assert.equal((await Storage.getInternationalData()).coachHistory.length, nationalTeam ? 2 : 0, "jogos da seleção no histórico dela");
    document.body._children.length = 0;
  }
});

/** Janela de Eliminatórias aberta no dia de início, com o estado gravado. */
async function openShortWindow() {
  const { iso: start, ev } = firstFifaDay("2026-01-01", "short");
  await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, lastClosedMonthIdx: 2026 * 12 + Number(start.slice(5, 7)) - 1 });
  const { win, intlData } = await fw.ensureFifaWindow(await Storage.getCoachInfo(), ev);
  return { start, ev, win, intlData };
}

test("falha ao gravar a etapa: a janela volta ao estado de antes e a nova tentativa repete a mesma etapa", async () => {
  const { win, intlData } = await openShortWindow();
  const before = reload(intlData);
  const save = Storage.saveInternationalData;
  Storage.saveInternationalData = async () => { throw new Error("disco cheio"); };
  try {
    await assert.rejects(fw.playFifaStep(win, intlData), /disco cheio/);
  } finally {
    Storage.saveInternationalData = save;
  }
  assert.equal(win.step, 0, "a etapa não avançou");
  assert.deepEqual(reload(intlData), before, "ranking e janela como antes");
  assert.equal(intlData.fifaWindow, win, "a tela continua com a mesma janela");
  const again = await fw.playFifaStep(win, intlData);
  assert.equal(again.step, 0, "repete a etapa 1");
});

test("fechamento com clique duplo fecha uma vez só", async () => {
  const { win, intlData } = await openShortWindow();
  while (!fw.windowReadyToClose(win)) await fw.playFifaStep(win, intlData);
  const history0 = ((await Storage.getMatchHistory()) || []).length;
  const recent0 = (intlData.recentResults || []).length;
  const [a, b] = await Promise.all([fw.closeFifaWindow(win, intlData), fw.closeFifaWindow(win, intlData)]);
  assert.ok(a);
  assert.equal(b, null, "o segundo clique não fecha de novo");
  const intlAfter = await Storage.getInternationalData();
  assert.equal(intlAfter.recentResults.length, recent0 + win.history.length, "resultados gravados uma vez");
  assert.equal(((await Storage.getMatchHistory()) || []).length, history0);
  assert.equal((await Storage.getInternationalData()).coachHistory.length, win.coachResults.length);
});

test("app fechado no meio do fechamento: a Data FIFA não é recriada nem jogada de novo", async () => {
  const { start, ev, win, intlData } = await openShortWindow();
  while (!fw.windowReadyToClose(win)) await fw.playFifaStep(win, intlData);
  // Simula a queda: intlData já fechado, coach ainda no dia da última etapa.
  const coachStale = reload(await Storage.getCoachInfo());
  await fw.closeFifaWindow(win, intlData);
  await Storage.saveCoachInfo(coachStale);
  const again = await fw.ensureFifaWindow(await Storage.getCoachInfo(), getFIFAEvent(coachStale.currentDate, "br") || ev);
  assert.equal(again.win, null, "não cria outra janela");
  assert.equal((await Storage.getInternationalData()).fifaWindow.start, start);
  assert.equal((await Storage.getCoachInfo()).matchDate, win.end, "o clube volta a jogar no fim da janela");
});

test("partida da seleção: o placar jogado entra na etapa e o clube não muda", async () => {
  const sim = await import("../script/simulation/simCore.js");
  const nm = await import("../script/international/nationalMatch.js");
  const { iso: start, ev } = firstFifaDay("2026-01-01", "short");
  await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, nationalTeam: "BRA" });
  const { win, intlData } = await fw.ensureFifaWindow(await Storage.getCoachInfo(), ev);
  const clubBefore = reload(appCore.squad);
  const budget = (await Storage.getCoachInfo()).budget;
  const infoBefore = reload(appCore.matchInfo);

  const { national, snap, game } = await playNational(sim, nm, win, intlData);
  assert.equal(national.squad.length, 23);
  assert.equal(new Set(national.squad.map((p) => p.id)).size, 23, "ids sem repetição");
  assert.equal(national.squad.filter((p) => p.status === "titular").length, 11);

  const after = await Storage.getInternationalData();
  assert.equal(after.fifaWindow.step, 1);
  const m = fw.stepMatches(after.fifaWindow.plan, 0).find((x) => [x.homeCode, x.awayCode].includes("BRA"));
  const mine = m.homeCode === "BRA" ? [m.score.homeScore, m.score.awayScore] : [m.score.awayScore, m.score.homeScore];
  assert.deepEqual(mine, [snap.homeScore, snap.awayScore], "home do motor é a seleção do usuário, mesmo visitante");
  assert.equal(m.score.homeGoals.length, m.score.homeScore);
  assert.equal(after.fifaWindow.coachResults[0].userScore, snap.homeScore);
  assert.ok(fw.stepMatches(after.fifaWindow.plan, 0).every((x) => x.played), "os outros jogos da etapa também");

  assert.deepEqual(reload(appCore.squad), clubBefore, "elenco do clube intacto");
  assert.deepEqual(reload(appCore.matchInfo), infoBefore, "dados da partida do clube intactos");
  const coach = await Storage.getCoachInfo();
  assert.deepEqual([coach.budget, coach.currentDate, coach.matchDate], [budget, start, addDays(start, 3)]);

  // Gravar de novo a mesma partida não joga a etapa seguinte.
  await nm.saveNationalResult(national, { userScore: 9, oppScore: 0 });
  assert.equal((await Storage.getInternationalData()).fifaWindow.step, 1);
  await assert.rejects(nm.saveNationalResult({ ...national, saved: null }, { userScore: 9, oppScore: 0 }), /já foi registrada/);
  game.stop();
});

test("partida da seleção: pênaltis no mata-mata e mando trocado chegam certos na janela", async () => {
  const nm = await import("../script/international/nationalMatch.js");
  for (const side of ["homeCode", "awayCode"]) {
    const { iso: start, ev } = firstFifaDay("2026-01-01", "tournament");
    await setup({ currentDate: start, matchDate: start, lastProcessedDate: start });
    const { win, intlData } = await fw.ensureFifaWindow(await Storage.getCoachInfo(), ev);
    const match = fw.stepMatches(win.plan, 0)[0];
    win.userNatCode = match[side];
    await Storage.saveInternationalData(intlData);
    const ctx = await nm.buildNationalMatch(win, intlData, appCore.squad);
    assert.equal(ctx.allowPenalties, true);
    const out = await nm.saveNationalResult(ctx, {
      userScore: 1, oppScore: 1, penalties: { home: 5, away: 4 },
      userGoals: [{ name: "Fulano", label: "45+2'" }], oppGoals: [{ name: "Beltrano", label: "80'" }],
    });
    assert.equal(out.winnerCode, match[side], "quem venceu nos pênaltis passa");
    const saved = fw.stepMatches((await Storage.getInternationalData()).fifaWindow.plan, 0)[0];
    const [mine, theirs] = side === "homeCode" ? ["home", "away"] : ["away", "home"];
    assert.deepEqual([saved.score.penalties[mine], saved.score.penalties[theirs]], [5, 4]);
    assert.deepEqual(saved.score[`${mine}Goals`], [{ scorer: "Fulano", min: 45 }]);
    const next = fw.stepMatches((await Storage.getInternationalData()).fifaWindow.plan, 1);
    assert.ok(next.some((x) => [x.homeCode, x.awayCode].includes(match[side])));
  }
});

test("Salvar tática na seleção: vale na próxima partida e não mexe na tática do clube", async () => {
  const nm = await import("../script/international/nationalMatch.js");
  const { iso: start, ev } = firstFifaDay("2026-01-01", "short");
  await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, nationalTeam: "BRA" });
  const { win, intlData } = await fw.ensureFifaWindow(await Storage.getCoachInfo(), ev);
  const ctx = await nm.buildNationalMatch(win, intlData, appCore.squad);
  const starters = ctx.squad.filter((p) => p.status === "titular");
  const outfield = starters.find((p) => p.aptitude[0] !== "GOL");
  const bench = ctx.squad.find((p) => p.status === "reserva" && p.aptitude[0] === outfield.aptitude[0]) || ctx.squad.find((p) => p.status === "reserva" && p.aptitude[0] !== "GOL");
  const ids = starters.map((p) => (p === outfield ? bench.id : p.id));
  const slots = Array.from({ length: 11 }, (_, i) => ({ t: 10 + i * 7, l: 50 }));
  await nm.saveNationalTactic(ctx, "4-4-2", ids, slots);
  const again = await nm.buildNationalMatch(win, await Storage.getInternationalData(), appCore.squad);
  assert.equal(again.formation, "4-4-2");
  assert.deepEqual(again.squad.filter((p) => p.status === "titular").map((p) => p.id), ids, "os 11 nas vagas salvas");
  assert.deepEqual(again.formations, { "4-4-2": slots }, "posições arrastadas voltam");
  assert.equal(await Storage.getCurrentFormation(), "4-3-3", "a do clube fica como estava");
});

test("partida da seleção: a Prancheta do clube não entra no jogo da seleção", async () => {
  const sim = await import("../script/simulation/simCore.js");
  const nm = await import("../script/international/nationalMatch.js");
  const { getTacticalPositions } = await import("../script/simulation/simTactics.js");
  const original = appCore.formations["4-3-3"];
  const scores = [];
  try {
    for (const dragged of [false, true]) {
      const { iso: start, ev } = firstFifaDay("2026-01-01", "short");
      await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, nationalTeam: "BRA" });
      const slots = getTacticalPositions("4-3-3").map((s) => ({ t: s.y, l: s.x }));
      // Clube com os três da frente recuados para a zaga.
      if (dragged) slots.slice(-3).forEach((s) => { s.t = 75; });
      appCore.formations["4-3-3"] = slots;
      const { win, intlData } = await fw.ensureFifaWindow(await Storage.getCoachInfo(), ev);
      const { snap, game } = await playNational(sim, nm, win, intlData);
      scores.push(JSON.stringify(snap));
      game.stop();
    }
  } finally {
    if (original) appCore.formations["4-3-3"] = original;
    else delete appCore.formations["4-3-3"];
  }
  assert.equal(scores[1], scores[0], "mesmo jogo com a Prancheta arrastada ou não");
});

test("partida da seleção: etapa gravada com falha no coach não prende o pós-jogo", async () => {
  const nm = await import("../script/international/nationalMatch.js");
  const { iso: start, ev } = firstFifaDay("2026-01-01", "short");
  await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, nationalTeam: "BRA" });
  const { win, intlData } = await fw.ensureFifaWindow(await Storage.getCoachInfo(), ev);
  const ctx = await nm.buildNationalMatch(win, intlData, appCore.squad);
  const save = Storage.saveCoachInfo;
  Storage.saveCoachInfo = async () => { throw new Error("disco cheio"); };
  try {
    await assert.rejects(nm.saveNationalResult(ctx, { userScore: 2, oppScore: 1 }), /disco cheio/);
  } finally {
    Storage.saveCoachInfo = save;
  }
  const out = await nm.saveNationalResult(ctx, { userScore: 2, oppScore: 1 });
  assert.equal(out.winnerCode, "BRA");
  const after = (await Storage.getInternationalData()).fifaWindow;
  assert.equal(after.step, 1, "a etapa não é jogada de novo");
  assert.equal(after.coachResults.length, 1);
  assert.equal((await Storage.getCoachInfo()).matchDate, addDays(start, 3));
});

test("disputa de pênaltis: usuário visitante aparece à direita no placar", async (t) => {
  const { startPenaltyShootout } = await import("../script/match/penalties.js");
  const { createRNG } = await import("../script/core/rng.js");
  const realTimeout = globalThis.setTimeout;
  t.after(() => { globalThis.setTimeout = realTimeout; });
  globalThis.setTimeout = (fn) => realTimeout(fn, 0);
  const shoot = (isUserHome) => new Promise((resolve) => {
    const scoreEl = { innerText: "" };
    startPenaltyShootout({
      homeActivePlayers: [], awayActivePlayers: [], matchInfo: { home: "Eu" }, currentOpponentName: "Rival",
      homeScore: 1, awayScore: 1, isActive: () => true, addLog() {}, delay: async () => {}, playSound() {},
      scoreEl, isUserHome, rng: createRNG("pens"), onComplete: (r) => resolve([scoreEl.innerText, r]),
    });
  });
  const [home, r] = await shoot(true);
  assert.equal(home, `1 (${r.home}) x (${r.away}) 1`);
  const [away, r2] = await shoot(false);
  assert.deepEqual(r2, r, "mesmo resultado");
  assert.equal(away, `1 (${r.away}) x (${r.home}) 1`);
});

/** Janela curta do Brasil com o primeiro titular de linha e um reserva no elenco do clube. */
async function windowWithClubPlayers() {
  const nm = await import("../script/international/nationalMatch.js");
  const { iso: start, ev } = firstFifaDay("2026-01-01", "short");
  await setup({ currentDate: start, matchDate: start, lastProcessedDate: start, nationalTeam: "BRA" });
  const pick = appCore.squad.filter((p) => p && p.aptitude[0] !== "GOL" && p.aptitude[0] !== "GL").slice(0, 3);
  pick.forEach((p) => Object.assign(p, { nationality: "Brazil", ovr: 95, baseOvr: 95, rating: 95, matchStatus: "normal", fitness: 100, form: 0 }));
  const { win, intlData } = await fw.ensureFifaWindow(await Storage.getCoachInfo(), ev);
  return { nm, start, win, intlData, pick };
}

test("convocados do clube: gols, energia e lesão são os da partida jogada", async () => {
  const { nm, win, intlData, pick } = await windowWithClubPlayers();
  const [scorer, hurt, idle] = pick;
  const caps = (p) => p.compStats?.international?.caps || 0;
  const before = pick.map(caps);
  const ctx = await nm.buildNationalMatch(win, intlData, appCore.squad);
  for (const p of pick) assert.ok(ctx.squad.some((x) => x.id === p.id), `${p.name} convocado`);
  await nm.saveNationalResult(ctx, { userScore: 2, oppScore: 0, duty: [
    { id: scorer.id, fitness: 50, rating: 9, goals: 2, assists: 1, injured: false },
    { id: hurt.id, fitness: 70, rating: 6.5, goals: 0, assists: 0, injured: true },
  ] });

  // Rodada 2: o cansaço continua e o lesionado fica fora.
  const mid = await Storage.getInternationalData();
  const ctx2 = await nm.buildNationalMatch(mid.fifaWindow, mid, appCore.squad);
  assert.equal(ctx2.squad.find((p) => p.id === scorer.id).fitness, 75);
  assert.equal(ctx2.squad.some((p) => p.id === hurt.id), false);
  assert.equal(ctx2.squad.filter((p) => p.status === "titular").length, 11);
  await nm.saveNationalResult(ctx2, { userScore: 1, oppScore: 1, duty: [{ id: scorer.id, fitness: 40, rating: 7, goals: 0, assists: 0, injured: false }] });

  const end = await Storage.getInternationalData();
  const { dutyReport } = await fw.closeFifaWindow(end.fifaWindow, end, appCore.squad);
  const { matchDayEnergy } = await import("../script/core/energy.js");
  assert.equal(caps(scorer), before[0] + 2);
  assert.deepEqual([scorer.compStats.international.goals, scorer.compStats.international.assists], [2, 1]);
  assert.deepEqual([scorer.fitness, matchDayEnergy(scorer)], [40, 65], "recupera dia a dia, como no clube");
  assert.equal(scorer.form, 1);
  assert.equal(hurt.matchStatus, "injury");
  assert.ok(hurt.injuryGames >= 1 && hurt.injuryGames <= 3);
  assert.equal(caps(idle), before[2], "quem não entrou não ganha jogo nem lesão");
  assert.equal(idle.matchStatus, "normal");
  assert.equal(dutyReport.find((r) => r.id === scorer.id).goals, 2);
});

test("11 salvos da seleção: só a vaga de quem saiu muda", async () => {
  const { nm, win, intlData } = await windowWithClubPlayers();
  const ctx = await nm.buildNationalMatch(win, intlData, appCore.squad);
  const xi = ctx.squad.filter((p) => p.status === "titular").map((p) => p.id);
  const slots = Array.from({ length: 11 }, (_, i) => ({ t: 10 + i * 7, l: 50 }));
  await nm.saveNationalTactic(ctx, ctx.formation, xi, slots);
  await nm.saveNationalResult(ctx, { userScore: 1, oppScore: 0, duty: xi.map((id, i) => ({ id, fitness: 80, rating: 7, goals: 0, assists: 0, injured: i === 5 })) });
  const mid = await Storage.getInternationalData();
  const next = (await nm.buildNationalMatch(mid.fifaWindow, mid, appCore.squad)).squad.filter((p) => p.status === "titular").map((p) => p.id);
  assert.equal(next.length, 11);
  assert.notEqual(next[5], xi[5]);
  assert.deepEqual(next.filter((_, i) => i !== 5), xi.filter((_, i) => i !== 5));
});

test("nome curto: sufixo leva o nome anterior", async () => {
  const { formatPitchShortName } = await import("../script/core/appUtils.js");
  assert.equal(formatPitchShortName("Vini Jr."), "Vini Jr.");
  assert.equal(formatPitchShortName("Bruno Guimarães"), "Guimarães");
});

test("11 salvos da seleção: lesionado no clube dá a vaga a alguém da posição, goleiro também", async () => {
  const { nm, win, intlData, pick } = await windowWithClubPlayers();
  const keeper = appCore.squad.find((p) => p && ["GOL", "GL"].includes(p.aptitude[0]));
  Object.assign(keeper, { nationality: "Brazil", ovr: 95, baseOvr: 95, rating: 95, matchStatus: "normal" });
  Object.assign(pick[0], { aptitude: ["ZE"] });
  // A janela fechou a lista antes de o goleiro virar brasileiro: aqui vale a do auxiliar.
  intlData.userCallUps = {};
  await Storage.saveInternationalData(intlData);
  const ctx = await nm.buildNationalMatch(win, intlData, appCore.squad);
  const xi = ctx.squad.filter((p) => p.status === "titular");
  const ids = xi.map((p) => p.id);
  const slots = Array.from({ length: 11 }, (_, i) => ({ t: 10 + i * 7, l: 50 }));
  await nm.saveNationalTactic(ctx, ctx.formation, ids, slots);
  for (const [who, ok] of [[pick[0], ["ZE", "ZAG"]], [keeper, ["GOL", "GL"]]]) {
    const at = ids.indexOf(who.id);
    assert.ok(at >= 0, `${who.name} era titular`);
    who.matchStatus = "injury";
    const next = (await nm.buildNationalMatch(win, await Storage.getInternationalData(), appCore.squad)).squad.filter((p) => p.status === "titular");
    who.matchStatus = "normal";
    assert.ok(next[at].aptitude.some((a) => ok.includes(a)), `${who.name} -> ${next[at].name} (${next[at].aptitude})`);
    assert.deepEqual(next.filter((_, i) => i !== at).map((p) => p.id), ids.filter((_, i) => i !== at));
  }
});

test("fechamento com falha ao gravar: a nova tentativa não soma em dobro", async () => {
  const { nm, win, intlData, pick } = await windowWithClubPlayers();
  const line = [{ id: pick[0].id, fitness: 60, rating: 8, goals: 1, assists: 0, injured: false }];
  await nm.saveNationalResult(await nm.buildNationalMatch(win, intlData, appCore.squad), { userScore: 1, oppScore: 0, duty: line });
  const mid = await Storage.getInternationalData();
  await nm.saveNationalResult(await nm.buildNationalMatch(mid.fifaWindow, mid, appCore.squad), { userScore: 1, oppScore: 0, duty: line });
  const end = await Storage.getInternationalData();
  const before = reload(appCore.squad);
  const save = Storage.saveInternationalData;
  Storage.saveInternationalData = async () => { throw new Error("disco cheio"); };
  try {
    await assert.rejects(fw.closeFifaWindow(end.fifaWindow, end, appCore.squad), /disco cheio/);
  } finally {
    Storage.saveInternationalData = save;
  }
  assert.deepEqual(reload(appCore.squad), before, "elenco como antes");
  assert.ok(await fw.closeFifaWindow(end.fifaWindow, end, appCore.squad), "fecha na segunda vez");
  const s = appCore.squad.find((p) => p?.id === pick[0].id).compStats.international;
  const old = before.find((p) => p?.id === pick[0].id).compStats?.international;
  assert.deepEqual([s.caps - (old?.caps || 0), s.goals - (old?.goals || 0)], [2, 2]);
});
