// Impressão digital da semente 424242 (fatia 0 da rodada 2).
// Vasco x Botafogo (partida isolada) e 10 rodadas de carreira do Vasco no Brasileirão.
// Uso: node build_tools/fingerprint_424242.mjs [--mundo | --rival] [--write]  (sem --write, imprime o JSON)
import fs from "node:fs";
import path from "node:path";
import { elements, fullRun, countingRng } from "./playtest_partida.mjs";

const rootDir = process.cwd();
export const FINGERPRINT_FILE = path.join(rootDir, "build_tools", "fixtures", "fingerprint_424242.json");
// Segunda impressão: a mesma carreira com os clubes negociando entre si.
export const WORLD_FINGERPRINT_FILE = path.join(rootDir, "build_tools", "fixtures", "fingerprint_424242_mundo.json");
// Terceira impressão: rival com formação e estilo próprios (coachInfo.rivalTactics).
export const RIVAL_FINGERPRINT_FILE = path.join(rootDir, "build_tools", "fixtures", "fingerprint_424242_rival.json");

// A carreira lê clubes e listas do disco, como o app faz pelo fetch.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const rel = String(url).replace(/^\.?\//, "").split("?")[0];
  const file = path.join(rootDir, rel);
  if (rel.startsWith("data/") && fs.existsSync(file)) {
    const body = fs.readFileSync(file, "utf8");
    return { ok: true, status: 200, json: async () => JSON.parse(body), text: async () => body };
  }
  return realFetch(url, opts);
};

const appCore = await import("../script/core/appCore.js");
const { setCareerSeed } = await import("../script/core/rng.js");
const { Storage } = await import("../script/core/appStorage.js");
const { createNewLeague } = await import("../script/league/leagueCore.js");
const { syncClubRosters } = await import("../script/core/clubRosters.js");
const { openMatchSimulation } = await import("../script/simulation/simCore.js");
const { catchUpToMatchDay } = await import("../script/core/dayClock.js");

const SEED = 424242;

function events(snap) {
  const goals = snap.logs.filter((e) => /log-goal/.test(e.type || "")).map((e) => `${e.minuteLabel || e.minute} ${e.text}`);
  const cards = [...snap.homeCards, ...snap.awayCards].map((c) => `${c.type} ${c.name}`);
  return { goals, cards, injuries: snap.homeInjuries.map((i) => i.name || i.id) };
}

async function matchPart({ rivalTactics = false } = {}) {
  const { snap, draws } = await fullRun(SEED, { rivalTactics });
  return {
    draws,
    score: `${snap.homeScore}x${snap.awayScore}`,
    referee: snap.referee,
    homeScorers: snap.homeScorers,
    awayScorers: snap.awayScorers,
    homeAssists: snap.homeAssists,
    awayAssists: snap.awayAssists,
    ...events(snap),
  };
}

async function careerPart({ rounds = 10, worldMarket = false, rivalTactics = false } = {}) {
  await Storage.clearAll();
  const vasco = JSON.parse(fs.readFileSync(path.join(rootDir, "data/teams/vascodagama.json"), "utf8"));
  appCore.squad.length = 0;
  appCore.squad.push(...structuredClone(vasco.squad));
  await Storage.saveCoachInfo({
    name: "Impressão 424242", teamFile: "vascodagama.json", teamName: "Vasco da Gama",
    specialty: "4-3-3", playstyle: "possession", startDate: "1/1/2026", currentDate: "2026-01-01",
    budget: 20000000, calendarType: "br", careerSeed: SEED, archivedNews: [], proposals: [],
    boardConfidence: 50, crowdConfidence: 50, seasonObjectives: [],
    events: { pending: null, history: [], seasonAgenda: [], rngSeed: 0, season: null }, careerSchema: 2, worldMarket, rivalTactics,
  });
  setCareerSeed(SEED);
  await Storage.setCurrentTeamFile("vascodagama.json");
  await Storage.setCurrentFormation("4-3-3");
  await Storage.saveSquad(appCore.squad);
  await createNewLeague("br");
  await syncClubRosters(); // no jogo, a primeira tela da carreira faz isso

  const played = [];
  for (let r = 0; r < rounds; r++) {
    // Tempo dia a dia: hoje vai até o dia do jogo antes de cada partida.
    await catchUpToMatchDay();
    await syncClubRosters(); // no jogo, Continuar e "Ir até o jogo" fazem isso (dayControls.js)
    const c = countingRng(SEED + r);
    const sim = await openMatchSimulation({ rng: c.rng, fastDelays: true });
    let guard = 0;
    while (!sim.getSnapshot().isMatchEnded && guard++ < 120) await sim.stepMinute();
    const snap = sim.getSnapshot();
    await elements.startSimBtn.onclick(); // pós-jogo real: liga, datas, lesões, finanças
    sim.stop();
    played.push({ draws: c.counter.draws, score: `${snap.homeScore}x${snap.awayScore}`, ...events(snap) });
  }
  // Fecha no dia do próximo jogo, como o pulo antigo deixava.
  await catchUpToMatchDay();

  const league = await Storage.getLeagueData();
  const coach = await Storage.getCoachInfo();
  const squad = await Storage.getSquad();
  const div = league.divisions.find((d) => d.table.some((t) => t.isUser));
  return {
    userMatches: played,
    currentRound: league.currentRound,
    table: [...div.table]
      .sort((a, b) => (b.pts - a.pts) || String(a.id).localeCompare(String(b.id)))
      .map((t) => `${t.id} ${t.pts}`),
    rounds: div.rounds.slice(0, rounds).map((rd) => rd.map((m) => `${m.home} ${m.homeScore}x${m.awayScore} ${m.away}`)),
    injuries: squad.filter((p) => p.matchStatus === "injury").map((p) => `${p.name} ${p.injuryGames}`),
    finances: {
      currentDate: coach.currentDate,
      budget: coach.budget,
      transferBudget: coach.transferBudget,
      // timestamp é o relógio do sistema: fora da impressão.
      transactions: (coach.transactions || []).map((t) => `${t.date} ${t.category} ${t.type} ${t.amount} ${t.desc}`),
    },
  };
}

export async function fingerprint() {
  return { seed: SEED, match: await matchPart(), career: await careerPart() };
}

export async function worldFingerprint() {
  return { seed: SEED, career: await careerPart({ worldMarket: true }) };
}

export async function rivalFingerprint() {
  return { seed: SEED, match: await matchPart({ rivalTactics: true }), career: await careerPart({ rivalTactics: true }) };
}

if (process.argv[1] && process.argv[1].endsWith("fingerprint_424242.mjs")) {
  const world = process.argv.includes("--mundo");
  const rival = process.argv.includes("--rival");
  const file = rival ? RIVAL_FINGERPRINT_FILE : world ? WORLD_FINGERPRINT_FILE : FINGERPRINT_FILE;
  const fp = await (rival ? rivalFingerprint() : world ? worldFingerprint() : fingerprint());
  if (process.argv.includes("--write")) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(fp, null, 2) + "\n");
    console.log(`gravado ${path.relative(rootDir, file)}`);
  } else {
    console.log(JSON.stringify(fp, null, 2));
  }
}
