import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const read = (relPath) => fs.readFileSync(path.join(rootDir, relPath), "utf8");

const memStorage = new Map();
const elements = {};

function makeEl(id = "", tagName = "div", dataset = {}, classNames = [], innerText = "") {
  const classes = new Set(classNames);
  const attrs = {};
  const node = {
    id,
    tagName: tagName.toUpperCase(),
    className: classNames.join(" "),
    dataset: { ...dataset },
    _children: [],
    _innerHTML: "",
    innerText,
    textContent: innerText,
    value: "",
    disabled: false,
    style: { display: "", opacity: "1", cursor: "pointer", width: "0%" },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, f) =>
        f === undefined
          ? classes.has(c)
            ? classes.delete(c)
            : classes.add(c)
          : f
            ? classes.add(c)
            : classes.delete(c),
      contains: (c) =>
        classes.has(c) || String(node.className || "").split(/\s+/).includes(c),
    },
    setAttribute(k, v) {
      attrs[k] = String(v);
    },
    getAttribute(k) {
      return attrs[k] ?? null;
    },
    appendChild(ch) {
      if (ch && ch.tagName === "#DOCUMENT-FRAGMENT") {
        this._children.push(...ch._children);
        ch._children.length = 0;
        return ch;
      }
      this._children.push(ch);
      return ch;
    },
    scrollTo() {},
    addEventListener(ev, fn) {
      this[`on${ev}`] = fn;
    },
    querySelectorAll(sel) {
      if (sel === ".sub-list-item") return [];
      if (sel === ".log-entry") return this._children;
      return [];
    },
    querySelector() {
      return null;
    },
    onclick: null,
    onchange: null,
  };
  Object.defineProperty(node, "innerHTML", {
    get() {
      if (this._children.length > 0 && !this._innerHTML) {
        return this._children.map((c) => c.innerHTML || "").join("\n");
      }
      return this._innerHTML;
    },
    set(val) {
      this._innerHTML = String(val ?? "");
      if (val === "") this._children = [];
    },
  });
  Object.defineProperty(node, "children", {
    get() {
      return this._children;
    },
  });
  return node;
}

const neededIds = [
  "simulationView", "simMatchTitle", "simRefereeName", "closeSimBtn",
  "simHomeTeamContainer", "simHomeTeam", "simHomeLogo", "simScore",
  "simAwayTeamContainer", "simAwayTeam", "simAwayLogo", "simScorers",
  "simHomeScorers", "simAwayScorers", "simProgressFill", "simMatchStats",
  "simStatsList", "statPossession", "statShots", "statShotsOnTarget",
  "statXG", "statPasses", "statTackles", "statSaves", "statFouls",
  "statCorners", "statOffsides", "statCards", "simQuickStatsBar",
  "simQuickPoss", "simQuickShots", "simQuickXG", "simLogFilterBar",
  "simLog", "simTime", "simSpeedControls", "pauseSimBtn", "startSimBtn",
  "penaltiesBtn", "simSubPanel", "simSubsLeft", "simFormationSelect",
  "simMiniPitch", "miniPitchPlayers", "simSubPreview", "simTabBenchBtn",
  "simTabStatsBtn", "simBenchPanel", "simBenchPosFilters",
  "simBenchSortFilters", "subInList", "confirmSubBtn",
  "simOpponentSelect", "simFormationSelectContainer",
  "pitch", "tableView", "dashboardView", "leagueView", "teamStatsView",
  "transferView", "inboxView", "playerDetailView", "negotiationView",
  "trainingView", "financeView", "sidebar",
];
neededIds.forEach((id) => {
  elements[id] = makeEl(id, "div");
});
elements.simOpponentSelect.value = "liverpool.json";
elements.simFormationSelect.value = "4-3-3";

const speedBtns = ["1", "2", "4"].map((speed, i) =>
  makeEl("", "button", { speed }, ["sim-speed-btn", ...(i === 0 ? ["active"] : [])], `${speed}x`),
);
const benchPosBtns = ["", "GL", "DEF", "MEI", "ATA"].map((pos, i) =>
  makeEl("", "button", { pos }, ["filter-btn", ...(i === 0 ? ["active"] : [])], pos || "TUDO"),
);
const benchSortBtns = ["rating", "fitness", "pos"].map((sort, i) =>
  makeEl("", "button", { sort }, ["sort-btn", ...(i === 0 ? ["active"] : [])], sort),
);

globalThis.window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  location: { href: "https://luanrocha55.github.io/corner-tactical-manager/" },
  idbKeyval: {
    get: async (k) => memStorage.get(k),
    set: async (k, v) => memStorage.set(k, v),
    del: async (k) => memStorage.delete(k),
    clear: async () => memStorage.clear(),
  },
};
globalThis.localStorage = {
  getItem: (k) => memStorage.get(k) ?? null,
  setItem: (k, v) => memStorage.set(k, String(v)),
  removeItem: (k) => memStorage.delete(k),
  clear: () => memStorage.clear(),
};
globalThis.CustomEvent = class CustomEvent {
  constructor(type, opts) {
    this.type = type;
    this.detail = opts?.detail;
  }
};
globalThis.document = {
  body: makeEl("body", "body"),
  getElementById: (id) => elements[id] || null,
  createElement: (tag) => makeEl("", tag),
  createDocumentFragment: () => makeEl("", "#document-fragment"),
  querySelectorAll: (sel) => {
    if (sel === "#simSpeedControls .sim-speed-btn") return speedBtns;
    if (sel === "#simBenchPosFilters .filter-btn") return benchPosBtns;
    if (sel === "#simBenchSortFilters .sort-btn") return benchSortBtns;
    return [];
  },
  querySelector: (sel) => {
    if (sel === "#simBenchPosFilters .filter-btn.active")
      return benchPosBtns.find((b) => b.classList.contains("active")) || null;
    if (sel === "#simBenchSortFilters .sort-btn.active")
      return benchSortBtns.find((b) => b.classList.contains("active")) || null;
    return null;
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};

const liverpoolData = JSON.parse(read("data/teams/liverpool.json"));
globalThis.fetch = async (url) => {
  if (String(url).includes("liverpool.json")) {
    return { ok: true, status: 200, json: async () => liverpoolData };
  }
  if (String(url).includes("teamsList.json")) {
    return { ok: true, status: 200, json: async () => [] };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

const { mulberry32, createRNG, normalizeSeed } = await import("../script/core/rng.js");
const appCore = await import("../script/core/appCore.js");
const { Storage } = await import("../script/core/appStorage.js");
const { handleMatchPostGame } = await import("../script/match/matchPostGame.js");
const { openMatchSimulation } = await import("../script/simulation/simCore.js");

const makeP = (id, name, pos, ovr, cap = false) => ({
  id,
  name,
  aptitude: [pos],
  ovr,
  rating: ovr,
  baseOvr: ovr,
  age: 25,
  foot: pos === "ZE" ? "Canhoto" : "Destro",
  fitness: 100,
  captain: cap,
  status: id <= 11 ? "titular" : "reserva",
  stats:
    pos === "GOL"
      ? { alc: ovr, seg: ovr, esp: ovr, ref: ovr, pos: ovr, vel: 50, sta: 75 }
      : { vel: ovr, fin: ovr, pas: ovr, dri: ovr, def: ovr, fis: ovr, sta: 80 },
});

function resetTestState() {
  memStorage.clear();
  appCore.squad.length = 0;
  appCore.squad.push(
    makeP(1, "GK Titular", "GOL", 81, false),
    makeP(2, "LE Titular", "LE", 78, false),
    makeP(3, "ZE Titular", "ZE", 80, false),
    makeP(4, "ZD Titular", "ZD", 79, false),
    makeP(5, "LD Titular", "LD", 78, false),
    makeP(6, "VOL Titular", "VOL", 82, false),
    makeP(7, "MC Titular", "MC", 80, false),
    makeP(8, "MEI Cap", "MEI", 83, true),
    makeP(9, "PE Titular", "PE", 79, false),
    makeP(10, "PD Titular", "PD", 80, false),
    makeP(11, "CA Titular", "CA", 82, false),
    makeP(12, "GK Reserva", "GOL", 76, false),
    makeP(13, "MC Reserva", "MC", 77, false),
    makeP(14, "CA Reserva", "CA", 79, false),
  );
  appCore.matchInfo.home = "Real Betis";
  appCore.matchInfo.away = "";
  appCore.matchInfo.tournament = "Amistoso Teste";
  delete appCore.matchInfo.seed;
}

async function runFullSeededMatch(seed, { finalize = false } = {}) {
  resetTestState();
  await Storage.saveCoachInfo({
    name: "Teste RNG",
    teamName: "Real Betis",
    playstyle: "possession",
    specialty: "4-3-3",
    currentDate: "2024-09-10",
    calendarType: "eu",
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("realbetis.json");

  const sim = await openMatchSimulation({ seed, fastDelays: true });
  let guard = 0;
  while (sim.getSnapshot().minute < 90 && guard++ < 80) {
    await sim.stepMinute();
  }
  const snap = sim.getSnapshot();
  assert.equal(snap.minute, 90);
  assert.equal(snap.seed, normalizeSeed(seed));
  assert.equal(appCore.matchInfo.seed, normalizeSeed(seed));

  if (finalize) {
    await elements.startSimBtn.onclick();
  }
  sim.stop();
  return snap;
}

test("mulberry32 e createRNG geram sequências determinísticas e respeitam faixas", () => {
  const g1 = mulberry32(133742);
  const g2 = mulberry32(133742);
  const g3 = mulberry32(999999);
  const seq1 = Array.from({ length: 20 }, () => g1());
  const seq2 = Array.from({ length: 20 }, () => g2());
  const seq3 = Array.from({ length: 20 }, () => g3());

  assert.deepEqual(seq1, seq2);
  assert.notDeepEqual(seq1, seq3);
  assert.ok(seq1.every((v) => v >= 0 && v < 1));

  const rngA = createRNG("save-seed-abc");
  const rngB = createRNG("save-seed-abc");
  assert.equal(rngA.seed, normalizeSeed("save-seed-abc"));
  assert.equal(rngA.seed, rngB.seed);

  const items = ["a", "b", "c", "d", "e"];
  for (let i = 0; i < 40; i++) {
    const fA = rngA.float(1.5, 4.5);
    const fB = rngB.float(1.5, 4.5);
    assert.equal(fA, fB);
    assert.ok(fA >= 1.5 && fA < 4.5);

    const iA = rngA.int(2, 7);
    const iB = rngB.int(2, 7);
    assert.equal(iA, iB);
    assert.ok(iA >= 2 && iA <= 7);

    assert.equal(rngA.pick(items), rngB.pick(items));
    assert.equal(rngA.chance(0.35), rngB.chance(0.35));
  }
});

test("arquivos de partida e simulação não contêm Math.random", () => {
  const nonCosmeticFiles = [
    "script/match/matchEngine.js",
    "script/match/matchPostGame.js",
    "script/match/narrator.js",
    "script/match/penalties.js",
    "script/simulation/simCore.js",
    "script/simulation/simTactics.js",
  ];
  for (const rel of nonCosmeticFiles) {
    const src = read(rel);
    assert.equal(/Math\.random/.test(src), false, `${rel} ainda usa Math.random`);
  }
});

test("mesma semente reproduz placar, eventos, estatísticas e grava seed no histórico/liga", async () => {
  const snapA = await runFullSeededMatch(133742, { finalize: true });
  const savedHistoryAfterA = await Storage.getMatchHistory();
  assert.ok(Array.isArray(savedHistoryAfterA) && savedHistoryAfterA.length === 1);
  assert.equal(savedHistoryAfterA[0].seed, 133742);

  const snapB = await runFullSeededMatch(133742);
  assert.deepEqual(snapA, snapB);

  const leagueMatchMock = { home: "usr", away: "opp", played: false };
  const leagueMock = {
    country: "es",
    currentRound: 1,
    divisions: [
      {
        id: 1,
        name: "La Liga",
        table: [
          { id: "usr", name: "Real Betis", isUser: true, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, ovr: 80 },
          { id: "opp", name: "Liverpool", p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, ovr: 84 },
        ],
        rounds: [[leagueMatchMock]],
      },
    ],
  };

  let registeredArgs = null;
  await handleMatchPostGame({
    homeScore: 2,
    awayScore: 1,
    matchInfo: { home: "Real Betis" },
    currentOpponent: { name: "Liverpool" },
    homePlayedIds: [1, 8, 11],
    homeScorersIds: [11, 8],
    homeCards: [],
    homeScorers: ["CA Titular", "MEI Cap"],
    awayScorers: ["M. Salah"],
    homeAssists: ["MEI Cap"],
    awayAssists: [],
    leagueData: leagueMock,
    currentMatchDate: "2024-09-10",
    homeInjuriesList: [],
    homeFitnessTracker: {},
    homeAssistsIds: [8],
    homeTacklesIds: [],
    isLeagueMatch: true,
    isCupMatch: false,
    isContinentalMatch: false,
    leagueMatch: leagueMatchMock,
    cupMatch: null,
    continentalMatch: null,
    isHomeInLeague: true,
    isHomeInCup: false,
    isHomeInContinental: false,
    awayActivePlayers: [],
    closeSimulationView: () => {},
    squad: appCore.squad,
    applyMatchResults: async () => {},
    registerMatchResult: async (...args) => {
      registeredArgs = args;
    },
    liveRatings: { 1: 7.1, 8: 7.8, 11: 8.2 },
    ratingsFinalized: true,
    penaltiesResult: null,
    matchStats: snapA.stats,
    rng: createRNG(555123),
    matchSeed: 555123,
  });

  assert.equal(leagueMatchMock.seed, 555123);
  assert.equal(registeredArgs[4].seed, 555123);
});

test("sementes diferentes geram resultados diferentes na simulação de partida", async () => {
  const seeds = [133742, 1001, 2025, 98765, 77777, 424242];
  const snaps = [];
  for (const s of seeds) {
    snaps.push(await runFullSeededMatch(s));
  }
  const uniqueSignatures = new Set(
    snaps.map(
      (x) =>
        `${x.homeScore}-${x.awayScore}|${x.stats.homeShots}-${x.stats.awayShots}|${x.logs.length}|${x.referee}`,
    ),
  );
  assert.ok(
    uniqueSignatures.size >= 3,
    `Esperado >= 3 assinaturas distintas entre sementes diferentes, obtidas ${uniqueSignatures.size}`,
  );
});
