// Seleções (tela de 29/12): os 11 pelo melhor, a lista com prazo, propostas, amistosos,
// campo neutro, histórico separado e o retorno dos convocados.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import "./fingerprint_424242.mjs"; // ambiente do app no Node (DOM simulado, fetch de data/, Storage)

const appFetch = globalThis.fetch;
const csv = fs.readFileSync(path.join(process.cwd(), "all_players.csv"), "utf8");
globalThis.fetch = async (url, opts) =>
  /all_players\.csv$/.test(String(url)) ? { ok: true, status: 200, text: async () => csv } : appFetch(url, opts);

const appCore = await import("../script/core/appCore.js");
const { setCareerSeed } = await import("../script/core/rng.js");
const { Storage } = await import("../script/core/appStorage.js");
const clock = await import("../script/core/dayClock.js");
const { nextFifaStart } = await import("../script/core/fifaCalendar.js");
const { getTacticalPositions } = await import("../script/simulation/simTactics.js");
const { favoritism } = await import("../script/match/preMatch.js");
const board = await import("../script/international/nationalBoard.js");
const list = await import("../script/international/nationalList.js");
const engine = await import("../script/international/internationalEngine.js");
const squads = await import("../script/international/nationalSquads.js");
const fw = await import("../script/international/fifaWindow.js");
const nm = await import("../script/international/nationalMatch.js");
const { NATIONS, nationFlagUrl } = await import("../script/international/nationsData.js");

const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function setup(coach = {}) {
  await Storage.clearAll();
  const vasco = JSON.parse(fs.readFileSync("data/teams/vascodagama.json", "utf8"));
  appCore.squad.length = 0;
  appCore.squad.push(...structuredClone(vasco.squad));
  await Storage.saveCoachInfo({
    name: "Teste", teamFile: "vascodagama.json", teamName: "Vasco da Gama", specialty: "4-3-3", playstyle: "possession",
    budget: 2e7, calendarType: "br", careerSeed: 7, archivedNews: [], proposals: [], boardConfidence: 50, crowdConfidence: 50,
    seasonObjectives: [], events: { pending: null, history: [], seasonAgenda: [], rngSeed: 0, season: null }, careerSchema: 2,
    weekDayOffset: 0, currentDate: "2026-01-01", matchDate: "2026-01-01", lastProcessedDate: "2026-01-01", ...coach,
  });
  setCareerSeed(7);
  await Storage.setCurrentTeamFile("vascodagama.json");
  await Storage.saveSquad(appCore.squad);
}
const state = async () => ({ coach: await Storage.getCoachInfo(), intl: await engine.getOrInitInternationalData() });

test("os 11 pelo melhor: 11 nomes, um goleiro no gol e ninguém fora da linha, nas 19 formações", async () => {
  const formations = Object.keys(JSON.parse(fs.readFileSync("data/tactics.json", "utf8")));
  assert.equal(formations.length, 19);
  const ui = fs.readFileSync("script/international/internationalUI.js", "utf8").match(/const FORMATIONS = \[([\s\S]*?)\]/)[1].match(/[\d-]{5,}/g);
  assert.deepEqual([...ui].sort(), [...formations].sort(), "a tela oferece as formações da Prancheta");
  for (const code of ["BRA", "JPN", "FIJ"]) {
    const { squad23 } = await squads.buildNationalSquad23(code);
    for (const f of formations) {
      const slots = getTacticalPositions(f);
      const xi = board.bestXI(slots, squad23);
      assert.equal(new Set(xi.map(board.keyOf)).size, 11, `${code} ${f}`);
      slots.forEach((s, i) => assert.equal(s.pos === "GOL", board.mainPos(xi[i]) === "GOL", `${code} ${f} ${s.pos}`));
    }
  }
  const jpn = await squads.buildNationalSquad23("JPN");
  const slots = getTacticalPositions(jpn.formation);
  jpn.starters.forEach((p, i) => assert.ok(board.fitAt(p, slots[i].pos) >= 0.85, `${p.name} na ${slots[i].pos}`));
  assert.equal(jpn.avgOvr, board.averageOvr(jpn.starters), "OVR do ranking = média dos titulares");
});

test("sugestão do auxiliar: 23 nomes por função; zagueiro do arquivo vale nos dois lados", async () => {
  const pool = await squads.nationalPool("BRA");
  const s = board.suggestList(pool);
  assert.equal(s.length, 23);
  assert.equal(board.keepersIn(s), 3);
  assert.ok(board.canSendList(s));
  const backs = pool.filter((p) => board.mainPos(p) === "ZE");
  assert.ok(backs.length && backs.every((p) => p.aptitude.includes("ZD")));
});

test("a lista enviada vale como está: menos de 23 não se completa", async () => {
  const pool = await squads.nationalPool("BRA");
  const keys = board.suggestList(pool).slice(0, 18).map(board.keyOf);
  assert.equal((await squads.buildNationalSquad23("BRA", [], keys)).squad23.length, 18);
});

test("lista: rascunho ao assumir, só vai com 23 e 2 goleiros, e o prazo é 7 dias antes", async () => {
  await setup();
  await engine.acceptNationalTeamJob("BRA", appCore.squad);
  const { coach, intl } = await state();
  assert.equal(intl.userCallUps.BRA, null, "nada vai à federação sozinho");
  const pool = await squads.nationalPool("BRA", appCore.squad);
  const draft = list.draftKeys(intl, "BRA", pool).map((k) => pool.find((p) => board.keyOf(p) === k));
  assert.equal(draft.length, 23);
  const s = list.listStatus(coach, intl, "BRA");
  assert.equal(s.block.key, nextFifaStart("2026-01-01", "br").iso);
  assert.equal(s.deadline, addDays(s.block.key, -7));
  assert.equal((await list.sendNationalList(coach, intl, "BRA", draft.slice(0, 22))).ok, false);
  const outfield = pool.filter((p) => board.mainPos(p) !== "GOL" && !draft.includes(p));
  const oneKeeper = [...draft.filter((p) => board.mainPos(p) !== "GOL"), draft.find((p) => board.mainPos(p) === "GOL"), ...outfield].slice(0, 23);
  assert.equal(board.keepersIn(oneKeeper), 1);
  assert.equal((await list.sendNationalList(coach, intl, "BRA", oneKeeper)).ok, false);
  assert.equal((await list.sendNationalList(coach, intl, "BRA", draft)).ok, true);
  const after = await state();
  assert.equal(after.intl.userCallUps.BRA.length, 23);
  assert.equal(after.coach.nationalList.sent, true);
});

test("prazo: aviso 3 dias antes, parada no último dia e, sem envio, a lista do auxiliar", async () => {
  const key = nextFifaStart("2026-01-01", "br").iso;
  const deadline = addDays(key, -7);
  const from = addDays(deadline, -5);
  await setup({ currentDate: from, matchDate: key, lastProcessedDate: from, nationalTeam: "BRA", nationalSince: "2026-01-01" });
  const only = { stopOn: ["nationalList"] };
  const warn = await clock.advanceToMatchDay(only);
  assert.deepEqual([warn.reason, warn.date], ["nationalList", addDays(deadline, -3)]);
  const last = await clock.advanceToMatchDay(only);
  assert.deepEqual([last.reason, last.date], ["nationalList", deadline]);
  const again = await clock.advanceToMatchDay(only);
  assert.ok(again.pending, "no último dia, Ir até o jogo não passa por cima");
  await clock.advanceOneDay();
  const { coach, intl } = await state();
  assert.equal(list.listStatus(coach, intl, "BRA").locked, true);
  assert.equal(intl.userCallUps.BRA.length, 23);
  const inbox = (await Storage.getInbox()).filter((m) => /^nat-list-BRA-/.test(m.id));
  assert.equal(inbox.length, 2, "um aviso e um encerramento");
  const { listStatus } = list;
  assert.equal((await list.sendNationalList(coach, intl, "BRA", [])).ok, false);
  assert.equal(listStatus({ ...coach, nationalSince: addDays(deadline, 1) }, { ...intl, userList: {} }, "BRA").deadline, key, "quem assume depois do prazo envia até o primeiro dia");
});

test("sem envio, a última lista enviada continua valendo", async () => {
  const key = nextFifaStart("2026-01-01", "br").iso;
  await setup({ currentDate: addDays(key, -6), matchDate: key, nationalTeam: "BRA", nationalSince: "2026-01-01" });
  const { coach, intl } = await state();
  const pool = await squads.nationalPool("BRA", appCore.squad);
  const mine = board.suggestList(pool).map(board.keyOf);
  mine[mine.length - 1] = board.keyOf(pool[pool.length - 1]);
  intl.userCallUps = { BRA: mine };
  const res = await list.settleNationalList(coach, intl, appCore.squad);
  assert.equal(res.messages.length, 1);
  assert.deepEqual(intl.userCallUps.BRA, mine);
});

test("o próximo jogo da tela é o que será disputado", async () => {
  for (const code of ["BRA", "JPN", "SOL"]) {
    await setup({ nationalTeam: code });
    const { coach, intl } = await state();
    const block = list.nextBlock(coach, intl, code);
    // A janela pode começar depois do primeiro dia do bloco: os confrontos são os mesmos.
    for (const start of [block.key, addDays(block.key, 2)]) {
      const c = { ...coach, currentDate: start, matchDate: start };
      const win = await fw.createFifaWindow({ coach: c, fifaEvent: block.ev, intlData: structuredClone(intl) });
      const pairs = (plan) => plan.rounds.map((r) => r.matches.map((m) => `${m.homeCode}-${m.awayCode}`));
      assert.deepEqual(pairs(win.plan), pairs(block.plan), `${code} ${start}`);
    }
  }
});

test("amistosos: as 60 jogam as duas rodadas, contra adversários diferentes", () => {
  setCareerSeed(7);
  const plan = engine.generateConfederationMatchday("short", "friendlies", null);
  const opp = Object.fromEntries(NATIONS.map((n) => [n.code, new Set()]));
  for (const r of plan.rounds) {
    assert.equal(r.matches.length, 30);
    for (const m of r.matches) {
      opp[m.homeCode].add(m.awayCode);
      opp[m.awayCode].add(m.homeCode);
    }
  }
  for (const [code, set] of Object.entries(opp)) assert.equal(set.size, 2, code);
});

test("campo neutro: torneio de seleções não dá mando", async () => {
  assert.deepEqual(favoritism(80, 80, true), [50, 50]);
  assert.ok(favoritism(80, 80)[0] > 50);
  // Mesmo confronto, muitas sementes: sem mando, a diferença de gols fica perto de zero ao inverter os lados.
  await setup();
  const run = async (neutral) => {
    let edge = 0;
    for (let i = 0; i < 150; i++) {
      for (const [h, a] of [["ESP", "FRA"], ["FRA", "ESP"]]) {
        const r = await engine.simulateNationalMatch(h, a, [], null, { rngKey: `n${i}`, neutral });
        edge += r.homeScore - r.awayScore;
      }
    }
    return edge / 300;
  };
  const [home, neutral] = await Promise.all([run(false), run(true)]);
  assert.ok(home - neutral > 0.1, `com mando ${home.toFixed(2)}, neutro ${neutral.toFixed(2)}`);
});

test("propostas: quatro no começo, uma vez só; sair do cargo não sorteia outras", async () => {
  await setup();
  let { coach, intl } = await state();
  assert.equal(engine.seedInitialOffers(coach, appCore.squad, intl), true);
  assert.equal(intl.jobOffers.length, 4);
  assert.equal(engine.seedInitialOffers(coach, appCore.squad, intl), false);
  await Storage.saveInternationalData(intl);
  await engine.acceptNationalTeamJob(intl.jobOffers[0].code, appCore.squad);
  await engine.resignNationalTeamJob();
  ({ coach, intl } = await state());
  assert.equal(coach.nationalTeam, null);
  assert.equal(engine.seedInitialOffers(coach, appCore.squad, intl), false);
  assert.deepEqual(intl.jobOffers, []);
});

test("a partida leva os 11, o capitão e o estilo escolhidos; a simulada usa os mesmos", async () => {
  const { iso, ev } = nextFifaStart("2026-01-01", "br");
  await setup({ currentDate: iso, matchDate: iso, lastProcessedDate: iso, nationalTeam: "BRA" });
  const { win, intlData } = await fw.ensureFifaWindow(await Storage.getCoachInfo(), ev);
  const pack = await squads.buildNationalSquad23("BRA", appCore.squad, intlData.userCallUps.BRA, false, "4-4-2");
  const xi = board.bestXI(getTacticalPositions("4-4-2"), pack.squad23);
  [xi[1], xi[2]] = [xi[2], xi[1]];
  const keys = xi.map(board.keyOf);
  Object.assign(intlData, {
    userFormation: "4-4-2", userLineups: { BRA: keys }, userLineupForm: { BRA: "4-4-2" },
    userStyle: { BRA: "ataque total" }, userCaptain: { BRA: keys[5] },
  });
  const ctx = await nm.buildNationalMatch(win, intlData, appCore.squad);
  const start = ctx.squad.filter((p) => p.status === "titular");
  assert.deepEqual(start.map((p) => p.poolKey), keys, "a ordem das vagas é a do técnico");
  assert.deepEqual(start.filter((p) => p.captain).map((p) => p.poolKey), [keys[5]]);
  assert.deepEqual([ctx.style, ctx.neutral], ["ataque total", false]);
  const goals = async (style) => {
    let n = 0;
    for (let i = 0; i < 200; i++) {
      const r = await engine.simulateNationalMatch("BRA", "ARG", appCore.squad, { ...intlData, rankings: null, userStyle: { BRA: style } }, { userNationalTeam: "BRA", rngKey: `s${i}` });
      n += r.homeScore;
    }
    return n;
  };
  const [attack, defend] = [await goals("ataque total"), await goals("retranca")];
  assert.ok(attack > defend, `ataque total ${attack}, retranca ${defend}`);
});

test("retorno ao clube: jogos e gols são os das partidas da janela", async () => {
  const { iso, ev } = nextFifaStart("2026-01-01", "br");
  await setup({ currentDate: iso, matchDate: iso, lastProcessedDate: iso });
  const p = appCore.squad.find((x) => ["CA", "PE", "PD"].includes(x.aptitude[0]));
  Object.assign(p, { nationality: "Argentina", ovr: 97, baseOvr: 97, rating: 97, matchStatus: "normal", form: 0 });
  const before = p.compStats?.international || { caps: 0, goals: 0 };
  const { win, intlData } = await fw.ensureFifaWindow(await Storage.getCoachInfo(), ev);
  while (win.step < fw.stepCount(win.plan)) await fw.runFifaStep(win, intlData, appCore.squad);
  const games = win.plan.rounds.flatMap((r) => r.matches).filter((m) => [m.homeCode, m.awayCode].includes("ARG"));
  const goals = games.flatMap((m) => [...m.score.homeGoals, ...m.score.awayGoals]).filter((g) => g.scorer === p.name).length;
  await fw.closeFifaWindow(win, intlData, appCore.squad);
  const s = p.compStats.international;
  assert.deepEqual([s.caps - before.caps, s.goals - before.goals], [games.length, goals]);
  assert.equal((await Storage.getInternationalData()).jobOffers.length, 4, "propostas novas depois da Data FIFA");
});

test("bandeiras: as 60 estão no jogo", () => {
  for (const n of NATIONS) assert.ok(fs.existsSync(nationFlagUrl(n)), n.name);
});
