// Tempo dia a dia (etapa 1): currentDate = hoje, matchDate = dia do próximo compromisso.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
// Mesmo ambiente da impressão digital: DOM falso, Storage em memória e fetch de data/.
import "./fingerprint_424242.mjs";

const appCore = await import("../script/core/appCore.js");
const { setCareerSeed, createRNG } = await import("../script/core/rng.js");
const { Storage } = await import("../script/core/appStorage.js");
const clock = await import("../script/core/dayClock.js");
const { advanceAfterMatch } = await import("../script/core/fifaCalendar.js");
const { OFFER_CHANCE_WEEK, OFFER_CHANCE_DAY, dailyChance } = await import("../script/core/transferEngine.js");
const { calculateClubAverageOvr, calculateMonthlyPayroll, calculateMonthlySponsorAndTV } = await import("../script/core/financeEngine.js");
const { advanceMarketAndSave } = await import("../script/core/marketData.js");

const SEED = 424242;
const rootDir = process.cwd();
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function setup(coachFields = {}, { listed = 0 } = {}) {
  await Storage.clearAll();
  const vasco = JSON.parse(fs.readFileSync(path.join(rootDir, "data/teams/vascodagama.json"), "utf8"));
  appCore.squad.length = 0;
  appCore.squad.push(...structuredClone(vasco.squad));
  // Reservas à venda e baratos: propostas e mesa de negociação andando.
  for (let i = 0; i < listed; i++) Object.assign(appCore.squad[18 + i], { transferStatus: "transfer", askPrice: 1e6 });
  await Storage.saveCoachInfo({
    name: "Relógio", teamFile: "vascodagama.json", teamName: "Vasco da Gama",
    specialty: "4-3-3", playstyle: "possession", startDate: "1/1/2026",
    budget: 20000000, calendarType: "br", careerSeed: SEED, archivedNews: [], proposals: [],
    boardConfidence: 50, crowdConfidence: 50, seasonObjectives: [],
    events: { pending: null, history: [], seasonAgenda: [], rngSeed: 0, season: null }, careerSchema: 2,
    weekDayOffset: 0,
    ...coachFields,
  });
  setCareerSeed(SEED);
  await Storage.setCurrentTeamFile("vascodagama.json");
  await Storage.saveSquad(appCore.squad);
}

// Estado gravado sem o relógio do sistema (timestamp de transação e de mensagem).
async function snapshot() {
  const strip = (v) => JSON.parse(JSON.stringify(v, (k, x) => (k === "timestamp" ? undefined : x)));
  return {
    coach: strip(await Storage.getCoachInfo()),
    squad: strip(await Storage.getSquad()),
    inbox: strip(await Storage.getInbox()),
  };
}

test("depois do jogo: hoje é o dia seguinte e o próximo jogo cai onde o pulo antigo caía", async () => {
  await setup({ currentDate: "2026-01-01", matchDate: "2026-01-01", lastClosedMonthIdx: 2026 * 12 });
  for (const type of ["league", "cup", "league", "continental", "league"]) {
    const before = structuredClone(await Storage.getCoachInfo());
    assert.equal(before.currentDate, before.matchDate, "joga no dia do jogo");
    const expected = addDays(before.currentDate, advanceAfterMatch({ weekDayOffset: before.weekDayOffset }, type).days);
    await appCore.applyMatchResults({}, [], [], [], [], [], {}, type, 0, { statsOnly: true });
    const after = await Storage.getCoachInfo();
    assert.equal(after.matchDate, expected, `${type}: próximo compromisso`);
    assert.equal(after.currentDate, addDays(before.currentDate, 1), `${type}: hoje`);
    assert.equal(after.lastProcessedDate, after.currentDate, "o dia seguinte já foi processado");
    await clock.catchUpToMatchDay();
  }
});

test("dia a dia até o jogo e advanceToMatchDay dão o mesmo coach, elenco e Inbox", async () => {
  const start = { currentDate: "2026-01-20", matchDate: "2026-02-10", lastClosedMonthIdx: 2026 * 12, lastProcessedDate: "2026-01-20" };
  await setup(start, { listed: 4 });
  let steps = 0;
  for (let r = await clock.advanceOneDay(); r.advanced; r = await clock.advanceOneDay()) steps++;
  const byDay = await snapshot();
  assert.equal(steps, 21);
  assert.equal(byDay.coach.currentDate, "2026-02-10");

  await setup(start, { listed: 4 });
  const reasons = [];
  for (let guard = 0; guard < 60; guard++) {
    const r = await clock.advanceToMatchDay();
    reasons.push(r.reason);
    if (r.reason === "matchDay") break;
    // Com resposta pendente o atalho não anda: o usuário segue com Continuar.
    if (r.pending && !(await clock.advanceOneDay()).advanced) break;
    if (!r.pending && r.days === 0) break;
  }
  const byStops = await snapshot();
  assert.ok(reasons.some((x) => x !== "matchDay"), `parou por decisão no caminho: ${reasons.join(",")}`);
  assert.deepEqual(byStops, byDay);
});

test("Ir até o jogo não passa por cima de resposta pendente; Continuar passa o dia", async () => {
  await setup({ currentDate: "2026-01-20", matchDate: "2026-01-25", lastClosedMonthIdx: 2026 * 12, lastProcessedDate: "2026-01-20",
    proposals: [{ id: 77, playerId: 1, playerName: "J", from: "Clube", value: 1e6, deadline: "2026-01-24" }] });
  const r = await clock.advanceToMatchDay();
  assert.equal(r.days, 0);
  assert.equal(r.pending, true);
  assert.deepEqual(r.stops.map((x) => [x.kind, x.id]), [["proposal", 77]]);
  assert.equal((await Storage.getCoachInfo()).currentDate, "2026-01-20", "não andou");
  assert.equal((await clock.advanceOneDay()).advanced, true, "Continuar segue valendo");
  // Prazo vencido não segura mais o atalho.
  const c = await Storage.getCoachInfo();
  c.proposals = [{ ...c.proposals[0], deadline: "2026-01-20" }];
  await Storage.saveCoachInfo(c);
  assert.equal((await clock.advanceToMatchDay({ stopOn: ["proposal"] })).pending, undefined);
});

test("virada do mês fecha no dia 1, uma vez, com folha e patrocínio do elenco", async () => {
  await setup({ currentDate: "2026-01-30", matchDate: "2026-02-03", lastClosedMonthIdx: 2026 * 12, lastProcessedDate: "2026-01-30" });
  const budget0 = (await Storage.getCoachInfo()).budget;
  const months0 = new Map(appCore.squad.map((p) => [p.id, p.contractMonths ?? 24]));
  await clock.advanceOneDay(); // 31/01: nada de mês
  assert.equal(((await Storage.getCoachInfo()).transactions || []).length, 0);
  await clock.advanceOneDay(); // 01/02: fecha janeiro
  const coach = await Storage.getCoachInfo();
  const tx = coach.transactions.filter((t) => t.category === "sponsor" || t.category === "wages");
  const valid = appCore.squad.filter(Boolean);
  assert.deepEqual(tx.map((t) => `${t.date} ${t.category} ${t.amount}`), [
    `01/02/2026 sponsor ${calculateMonthlySponsorAndTV(calculateClubAverageOvr(valid))}`,
    `01/02/2026 wages ${calculateMonthlyPayroll(valid)}`,
  ]);
  assert.equal(coach.budget - budget0, tx[0].amount - tx[1].amount);
  assert.equal(coach.lastClosedMonthIdx, 2026 * 12 + 1);
  for (const p of valid) assert.equal(p.contractMonths, months0.get(p.id) - 1, `${p.name}: um mês a menos`);
  assert.ok((await Storage.getInbox()).some((m) => m.id === "finance-monthly-2026-02-01"));
  await clock.advanceToMatchDay({ stopOn: [] }); // 02 e 03/02: sem novo fechamento
  assert.equal((await Storage.getCoachInfo()).transactions.length, coach.transactions.length);
});

test("não passa do dia do jogo e não processa o mesmo dia duas vezes", async () => {
  await setup({ currentDate: "2026-03-02", matchDate: "2026-03-04", lastClosedMonthIdx: 2026 * 12 + 2, lastProcessedDate: "2026-03-02" });
  assert.equal((await clock.advanceOneDay()).isMatchDay, false);
  const r = await clock.advanceOneDay();
  assert.deepEqual([r.advanced, r.isMatchDay, r.date], [true, true, "2026-03-04"]);
  const stop = await clock.advanceOneDay();
  assert.deepEqual([stop.advanced, stop.reason, stop.date], [false, "matchDay", "2026-03-04"]);
  assert.deepEqual(await clock.advanceToMatchDay(), { reason: "matchDay", days: 0, date: "2026-03-04", matchDate: "2026-03-04", stops: [] });
  const coach = await Storage.getCoachInfo();
  assert.equal(coach.currentDate, "2026-03-04");
  assert.equal((await clock.processDay(coach)).processed, false, "dia já processado");
});

test("save antigo sem matchDate abre no dia do jogo; pulos caem no dia do compromisso", async () => {
  await setup({ currentDate: "2026-05-06" });
  assert.equal(clock.matchDayOf(await Storage.getCoachInfo()), "2026-05-06");
  assert.equal(await appCore.initSystem(appCore.squad), true);
  const coach = await Storage.getCoachInfo();
  assert.equal(coach.matchDate, "2026-05-06");
  assert.equal(clock.isMatchDay(coach), true);
  assert.equal((await clock.advanceOneDay()).reason, "matchDay");

  // Data FIFA / virada de temporada: hoje = matchDate = data nova, já processada.
  coach.currentDate = "2026-06-20";
  await advanceMarketAndSave(coach, async () => {});
  const landed = await Storage.getCoachInfo();
  assert.deepEqual([landed.currentDate, landed.matchDate, landed.lastProcessedDate], ["2026-06-20", "2026-06-20", "2026-06-20"]);
});

test("calendário ancora no dia do jogo, não em hoje", async () => {
  await setup({ currentDate: "2026-01-01", matchDate: "2026-01-01" });
  const { createNewLeague, buildUserSeasonSchedule } = await import("../script/league/leagueCore.js");
  await createNewLeague("br");
  const league = await Storage.getLeagueData();
  const base = await Storage.getCoachInfo();
  const dates = (c) => buildUserSeasonSchedule(league, "vascodagama.json", c).map((f) => f.dateISO);
  const onMatchDay = dates({ ...base, currentDate: "2026-01-01", matchDate: "2026-01-01" });
  assert.deepEqual(dates({ ...base, currentDate: "2025-12-29", matchDate: "2026-01-01" }), onMatchDay);
  assert.deepEqual(dates({ ...base, currentDate: "2026-01-01", matchDate: undefined }), onMatchDay, "save antigo");
});

test("propostas: chance diária composta em 7 dias dá a chance semanal de antes", () => {
  assert.deepEqual([...OFFER_CHANCE_WEEK], [0.03, 0.15, 0.3, 0.45]);
  OFFER_CHANCE_WEEK.forEach((week, i) => {
    const day = OFFER_CHANCE_DAY[i];
    assert.equal(day, dailyChance(week));
    assert.ok(day > 0 && day < week);
    assert.ok(Math.abs(1 - (1 - day) ** 7 - week) < 1e-12, `nível ${i}`);
  });
  // Conferência por sorteio: 7 dias com p_dia, muitas semanas.
  let hit = 0;
  const weeks = 200000;
  const rng = createRNG(12345);
  const next = () => rng.next();
  for (let w = 0; w < weeks; w++) {
    let got = false;
    for (let d = 0; d < 7; d++) if (next() < OFFER_CHANCE_DAY[3]) got = true;
    if (got) hit++;
  }
  assert.ok(Math.abs(hit / weeks - 0.45) < 0.01, `${hit / weeks}`);
});

test("cabeçalho: dias até o jogo, aviso das paradas e o dia do jogo no calendário", async () => {
  const ui = await import("../script/ui/dayControls.js");
  assert.equal(ui.daysUntilMatch({ currentDate: "2026-01-13", matchDate: "2026-01-17" }), 4);
  assert.equal(ui.daysUntilMatch({ currentDate: "2026-01-17", matchDate: "2026-01-17" }), 0);
  assert.equal(ui.daysUntilMatch({ currentDate: "2026-01-17" }), 0, "save antigo: hoje é dia de jogo");
  assert.equal(ui.daysLeftText(1), "falta 1 dia");
  assert.equal(ui.daysLeftText(3), "faltam 3 dias");
  assert.equal(ui.stopNotice([]), null);
  assert.equal(ui.stopNotice([{ kind: "outra" }]), null);
  const n = ui.stopNotice([{ kind: "proposal" }, { kind: "event" }, { kind: "proposal" }]);
  assert.deepEqual(n.lines, ["2 propostas por jogadores do elenco", "1 decisão da Presidência"]);
  assert.equal(n.view, "transfer");
  assert.equal(ui.stopNotice([{ kind: "sponsor" }]).view, "inbox");
  assert.equal(ui.stopNotice([{ kind: "federation" }]).view, "finance");

  const { calendarHtml } = await import("../script/ui/painel.js");
  const cal = calendarHtml({ currentDate: "2026-01-13", calendarType: "eu", schedule: [], matchDate: "2026-01-17" });
  const cell = (d) => cal.html.match(new RegExp(`<div class="([^"]*)"[^>]*>(?:<span class="bg[^"]*"[^>]*></span>)?<span class="dd">${d}</span>`))?.[1] || "";
  assert.match(cell(13), /\bhj\b/);
  assert.doesNotMatch(cell(13), /\bnx\b/);
  assert.match(cell(17), /\bnx\b/);
  const same = calendarHtml({ currentDate: "2026-01-17", calendarType: "eu", schedule: [], matchDate: "2026-01-17" });
  assert.doesNotMatch(same.html, /\bnx\b/, "no dia do jogo só o anel de hoje");
});

test("energia: o total do jogo entra dia a dia e no dia do próximo jogo é o de antes", async () => {
  const { scheduleRecovery, recoverOneDay, matchDayEnergy } = await import("../script/core/energy.js");
  for (const gain of [25, 35]) for (let end = 0; end <= 100; end += 1) for (const days of [1, 3, 4, 7]) {
    const p = {};
    scheduleRecovery(p, end, gain);
    const before = Math.min(100, end + gain);
    assert.equal(p.fitness, end);
    assert.equal(matchDayEnergy(p), before);
    let last = p.fitness;
    for (let d = days; d >= 1; d--) {
      recoverOneDay([p], d);
      assert.ok(p.fitness >= last, "nunca desce");
      last = p.fitness;
    }
    assert.equal(p.fitness, before, `${end}+${gain} em ${days} dias`);
    assert.equal("energyPending" in p, false);
  }

  // Treino no meio da semana pesa igual ao fluxo antigo.
  const p = {};
  scheduleRecovery(p, 80, 35);
  recoverOneDay([p], 4);
  p.fitness -= 7;
  for (const d of [3, 2, 1]) recoverOneDay([p], d);
  assert.equal(p.fitness, 93);

  // No relógio do jogo: sobe um pouco por dia e completa no dia do jogo.
  await setup({ currentDate: "2026-03-02", matchDate: "2026-03-05", lastClosedMonthIdx: 2026 * 12 + 2, lastProcessedDate: "2026-03-02" });
  const mine = appCore.squad.find(Boolean);
  mine.fitness = 60;
  mine.energyPending = 30;
  const seen = [];
  for (let i = 0; i < 3; i++) {
    await clock.advanceOneDay();
    seen.push(mine.fitness);
  }
  assert.deepEqual(seen, [70, 80, 90]);
  assert.equal((await Storage.getSquad()).find((x) => x.id === mine.id).fitness, 90, "gravado no save");
});

test("energia: treino coletivo dá no dia do jogo o mesmo total de antes, até para quem saiu exausto", async () => {
  const { scheduleRecovery, recoverOneDay } = await import("../script/core/energy.js");
  const { applyTeamTrainingPlan, TEAM_TRAINING_PLANS } = await import("../script/core/training.js");
  for (const [key, plan] of Object.entries(TEAM_TRAINING_PLANS)) for (const end of [5, 20, 30, 40, 70, 90, 100]) for (const trainDay of [7, 4, 1]) {
    const p = { id: 1, name: "X", form: 0 };
    scheduleRecovery(p, end, 25);
    for (let d = 7; d >= 1; d--) {
      recoverOneDay([p], d);
      if (d === trainDay) applyTeamTrainingPlan([p], key);
    }
    const old = Math.max(35, Math.min(100, Math.min(100, end + 25) + plan.staminaDelta));
    assert.equal(p.fitness, old, `${key}, saiu com ${end}, treino a ${trainDay} dias`);
    assert.equal("energyPending" in p, false);
  }
});
