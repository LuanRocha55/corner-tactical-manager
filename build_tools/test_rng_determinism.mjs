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
  "simHomeScorers", "simAwayScorers", "simProgressFill", "simFlow", "simMatchStats",
  "simStatsList", "statPossession", "statShots", "statShotsOnTarget",
  "statXG", "statPasses", "statTackles", "statSaves", "statFouls",
  "statCorners", "statOffsides", "statCards", "simQuickStatsBar",
  "simQuickPoss", "simQuickShots", "simQuickXG", "simLogFilterBar",
  "simLog", "simTime", "simSpeedControls", "pauseSimBtn", "startSimBtn",
  "penaltiesBtn", "simSubPanel", "simSubsLeft", "simFormationSelect",
  "simMiniPitch", "miniPitchPlayers", "simSubPreview", "simTabBenchBtn",
  "simTabStatsBtn", "simBenchPanel", "simBenchPosFilters",
  "simBenchSortFilters", "subInList", "confirmSubBtn", "simArrangeBtn", "simAutoPickBtn", "simSaveTacticBtn",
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

const { mulberry32, createRNG, normalizeSeed, careerRNG, setCareerSeed, careerSeedFor } = await import("../script/core/rng.js");
const { simulateCurrentRound, drawContinentalGroups } = await import("../script/league/leagueCore.js");
const appCore = await import("../script/core/appCore.js");
const { Storage } = await import("../script/core/appStorage.js");
const { handleMatchPostGame } = await import("../script/match/matchPostGame.js");
const { openMatchSimulation } = await import("../script/simulation/simCore.js");
const { degradeStamina } = await import("../script/match/matchEngine.js");
const { getTacticsModifiers } = await import("../script/match/matchTactics.js");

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

function resetTestState(teamName = "Real Betis") {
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
  appCore.matchInfo.home = teamName;
  appCore.matchInfo.away = "";
  appCore.matchInfo.tournament = "Amistoso Teste";
  delete appCore.matchInfo.seed;
}

async function runFullSeededMatch(seed, { finalize = false, tactics, teamName = "Real Betis" } = {}) {
  resetTestState(teamName);
  await Storage.saveCoachInfo({
    name: "Teste RNG",
    teamName,
    playstyle: "possession",
    specialty: "4-3-3",
    currentDate: "2024-09-10",
    calendarType: "eu",
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("realbetis.json");

  const sim = await openMatchSimulation({
    seed,
    fastDelays: true,
    ...(tactics ? { tactics } : {}),
  });
  let guard = 0;
  while (!sim.getSnapshot().isMatchEnded && guard++ < 120) {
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
    matchEvents: { substitutions: [{ side: "away", outName: "Saiu Rival", outPos: "PE", inName: "Entrou Rival", label: "61'" }] },
  });

  assert.equal(leagueMatchMock.seed, 555123);
  assert.equal(leagueMock.ratings["Saiu Rival (Liverpool)"]?.matches, 1, "rival que saiu conta nas notas da liga");
  assert.equal(registeredArgs[4].seed, 555123);
});

test("agência tática: mesma semente e mesmas decisões (Vasco) repetem o mesmo jogo", async () => {
  const tactics = { posture: "offensive", pressure: "high", rhythm: "high", marking: "individual" };
  const snapA = await runFullSeededMatch(424242, { tactics, teamName: "Vasco da Gama" });
  const snapB = await runFullSeededMatch(424242, { tactics, teamName: "Vasco da Gama" });
  assert.deepEqual(snapA, snapB);
  assert.ok(
    snapA.logs.some((entry) => /Fim do primeiro tempo/.test(entry.text)),
    "apito do intervalo narrado",
  );
  assert.ok(
    !snapA.logs.some((entry) => /INTERVALO \(45'\): decisão tática/.test(entry.text)),
    "decisão do intervalo vai para o cartão da tela do jogo, não para a transmissão",
  );
  assert.ok(
    snapA.logs.some((entry) => /ERRO FORÇADO/.test(entry.text)),
    "pressão alta gerou erro forçado narrado na semente",
  );

  // Cansaço: o dreno da pressão/ritmo altos derruba mais a estamina que o neutro.
  const mods = getTacticsModifiers(tactics);
  const makeRunner = () => [
    { id: 1, name: "Vasco - Jogador", aptitude: ["MC"], currentStamina: 100, stats: { sta: 75 } },
  ];
  const high = makeRunner();
  const neutral = makeRunner();
  for (let i = 0; i < 20; i++) {
    degradeStamina(high, false, null, mods.staminaDrain);
    degradeStamina(neutral, false, null, 1);
  }
  assert.ok(
    high[0].currentStamina < neutral[0].currentStamina,
    `pressão alta cansa mais: ${high[0].currentStamina} < ${neutral[0].currentStamina}`,
  );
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

test("jogabilidade inteira sem Math.random fora da lista permitida", () => {
  const allowed = new Set([
    "script/core/appStorage.js", // id do slot de save
    "script/core/rng.js", // origem da semente
    "script/simulation/audio.js", // ruído de áudio
  ]);
  const walk = (dir) =>
    fs.readdirSync(path.join(rootDir, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith(".js") ? [`${dir}/${e.name}`] : [],
    );
  const gameplayFiles = walk("script").filter((rel) => !allowed.has(rel));
  assert.ok(gameplayFiles.includes("script/league/aiMatchSim.js"));
  const offenders = gameplayFiles.filter((rel) => /Math\.random/.test(read(rel)));
  assert.deepEqual(offenders, []);
});

test("careerRNG repete por semente e chave e muda com outra semente", () => {
  setCareerSeed(4242);
  const a = Array.from({ length: 5 }, () => careerRNG("injury", "2025-08-10", 7).next());
  const a2 = careerRNG("injury", "2025-08-10", 7).next();
  const otherKey = careerRNG("injury", "2025-08-11", 7).next();
  setCareerSeed(9999);
  const b = careerRNG("injury", "2025-08-10", 7).next();
  setCareerSeed(null);
  assert.equal(a[0], a2);
  assert.ok(a.every((v) => v === a2), "mesma chave recria o mesmo gerador");
  assert.notEqual(a2, otherKey);
  assert.notEqual(a2, b);
  assert.equal(careerSeedFor({ careerSeed: 55 }), normalizeSeed(55));
  assert.equal(
    careerSeedFor({ teamFile: "x.json", name: "T", startDate: "1/1/2025" }),
    careerSeedFor({ teamFile: "x.json", name: "T", startDate: "1/1/2025" }),
  );
});

function aiLeague() {
  const teams = ["A", "B", "C", "D", "E", "F"].map((n, i) => ({
    id: n.toLowerCase(), name: n, ovr: 70 + i * 2, pts: 0, j: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0, sg: 0,
  }));
  return {
    type: "teste", baseYear: 2025, currentRound: 1,
    divisions: [{ level: 1, name: "1ª Divisão", table: teams, rounds: [[
      { home: "a", away: "b" }, { home: "c", away: "d" }, { home: "e", away: "f" },
    ]] }],
  };
}

async function playAiRound(seed) {
  setCareerSeed(seed);
  await Storage.saveLeagueData(aiLeague());
  await simulateCurrentRound(true);
  const data = await Storage.getLeagueData();
  setCareerSeed(null);
  return { scores: data.divisions[0].rounds[0].map((m) => [m.homeScore, m.awayScore]), scorers: data.scorers };
}

test("rodada da IA repete com a mesma semente de carreira", async () => {
  const r1 = await playAiRound(1234);
  const r2 = await playAiRound(1234);
  assert.deepEqual(r1, r2);
  const others = [];
  for (const s of [5, 6, 7, 8]) others.push(JSON.stringify(await playAiRound(s)));
  assert.ok(others.some((o) => o !== JSON.stringify(r1)), "outras sementes mudam a rodada");
});

test("sorteio continental repete com a mesma semente de carreira", () => {
  const teams = Array.from({ length: 16 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, country: `C${i % 6}` }));
  const draw = (seed) => {
    setCareerSeed(seed);
    const g = drawContinentalGroups(teams, 4, (t) => t.country);
    setCareerSeed(null);
    return JSON.stringify(g);
  };
  assert.equal(draw(77), draw(77));
});

test("semente inválida vira semente fixa e carreira nova aplica a própria semente", () => {
  const coach = { teamFile: "x.json", teamName: "X", name: "T", startDate: "1/1/2025", currentDate: "2025-07-01" };
  const derived = careerSeedFor(coach);
  assert.equal(careerSeedFor({ ...coach, careerSeed: "" }), derived);
  assert.equal(careerSeedFor({ ...coach, careerSeed: NaN }), derived);
  assert.notEqual(careerSeedFor({ name: "A", currentDate: "2025-07-01" }), careerSeedFor({ name: "B", currentDate: "2025-07-01" }));
  const teams = read("script/ui/teams.js");
  const save = teams.indexOf("await Storage.saveCoachInfo(coachData);");
  const apply = teams.indexOf("setCareerSeed(coachData.careerSeed);");
  const league = teams.indexOf("await autoInitLeague();");
  assert.ok(save >= 0 && save < apply && apply < league, "setCareerSeed antes de gerar a liga");
  // Propostas de seleção não têm mais sorteio sem limite: só as do começo e as de cada Data FIFA.
  assert.doesNotMatch(read("script/international/internationalUI.js"), /generateNationalJobOffers|offerRefreshCount/);
});

test("sorteio continental muda a cada temporada com os mesmos classificados", () => {
  const teams = Array.from({ length: 32 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, ovr: 70 + (i % 10) }));
  const season = (year) => {
    setCareerSeed(2024);
    const g = drawContinentalGroups(teams, 8, () => null, careerRNG("new-league", "league", "male", year));
    setCareerSeed(null);
    return JSON.stringify(g);
  };
  assert.equal(season(2025), season(2025), "mesma temporada repete");
  assert.notEqual(season(2025), season(2026), "temporada nova sorteia de novo");

  const core = read("script/league/leagueCore.js");
  const create = core.slice(core.indexOf("export async function createNewLeague("));
  assert.match(create, /buildContinentalData\(\s*continentalName,[\s\S]*?leagueGenRng,\s*\)/);
  assert.match(create, /buildCupData\(cupTeams, leagueGenRng\)/);
  assert.match(core, /careerRNG\("repair-cup", data\.baseYear, userLeague\)/);
});

test("aposentadoria depende da idade e do desgaste da posição", () => {
  for (const [position, threshold] of [["PE", 33], ["MC", 34], ["ZE", 35], ["GOL", 37]]) {
    const chance = (age) => appCore.getRetirementChance({ age, aptitude: [position] });
    assert.equal(chance(threshold - 1), 0);
    assert.equal(chance(threshold), 0.08);
    assert.ok(chance(threshold + 1) > chance(threshold));
    assert.equal(chance(threshold + 8), 1);
  }
});
