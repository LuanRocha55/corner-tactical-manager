import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createStagePresenter, HOLD_BUDGET_MS } from "../script/match/visual/presenter.js";
import { LEVEL_SPECIAL } from "../script/match/visual/matchEventKinds.js";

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
      add: (...c) => {
        c.forEach((x) => classes.add(x));
        node.className = [...classes].join(" ");
      },
      remove: (...c) => {
        c.forEach((x) => classes.delete(x));
        node.className = [...classes].join(" ");
      },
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
    prepend(ch) {
      this._children.unshift(ch);
      return ch;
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
    removeEventListener() {},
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
  "simHomeScorers", "simAwayScorers", "simTimeline", "simFlow", "simMatchStats",
  "simStatsList", "statPossession", "statShots", "statShotsOnTarget",
  "statXG", "statPasses", "statTackles", "statSaves", "statFouls",
  "statCorners", "statOffsides", "statCards", "simQuickStatsBar",
  "simQuickPoss", "simQuickShots", "simQuickXG", "simLogFilterBar",
  "simLog", "simTime", "simSpeedControls", "pauseSimBtn", "startSimBtn",
  "penaltiesBtn", "simSubPanel", "simSubsLeft", "simFormationSelect",
  "subOutList", "simSubPreview", "simTabBenchBtn",
  "simTabStatsBtn", "simBenchPanel", "simBenchPosFilters",
  "simBenchSortFilters", "subInList", "confirmSubBtn", "simArrangeBtn", "simAutoPickBtn", "simSaveTacticBtn",
  "simOpponentSelect", "simFormationSelectContainer",
  "pitch", "tableView", "dashboardView", "leagueView", "teamStatsView",
  "transferView", "inboxView", "playerDetailView", "negotiationView",
  "trainingView", "financeView", "sidebar",
  "simStageLegend", "simStageSeal", "simStageSkip", "simStageCaption",
  "simStageTerritory", "simStageMomentum", "simTacticsTab",
  "simPostureSelect", "simPressureSelect", "simRhythmSelect", "simMarkingSelect",
  "cancelSubSelBtn", "simTacticsWarning", "simTacticsNote", "simMatchCard", "simMiniPitch", "simTabBenchSubs", "simBackToGameBtn", "simSwapOut", "simSwapIn",
];
neededIds.forEach((id) => {
  elements[id] = makeEl(id, "div");
});
elements.simOpponentSelect.value = "liverpool.json";
elements.simFormationSelect.value = "4-3-3";

function installStageCanvas() {
  const canvas = makeEl("simStageCanvas", "canvas");
  const grad = { addColorStop() {} };
  canvas.width = 1050;
  canvas.height = 680;
  canvas.getContext = () => ({
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    arc() {},
    fill() {},
    save() {},
    restore() {},
    translate() {},
    fillText() {},
    closePath() {},
    clearRect() {},
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => grad,
  });
  elements.simStageCanvas = canvas;
}
function removeStageCanvas() {
  delete elements.simStageCanvas;
}

const speedBtns = ["1", "2", "4"].map((speed, i) =>
  makeEl("", "button", { speed }, ["sim-speed-btn", ...(i === 0 ? ["active"] : [])], `${speed}x`),
);

const posFilterBtns = ["", "GL", "DEF", "MEI", "ATA"].map((pos, i) =>
  makeEl("", "button", { pos }, ["filter-btn", ...(i === 0 ? ["active"] : [])], pos || "TUDO"),
);
const sortFilterBtns = ["rating", "fitness", "pos"].map((sort, i) =>
  makeEl("", "button", { sort }, ["sort-btn", ...(i === 0 ? ["active"] : [])], sort.toUpperCase()),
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
    if (sel === "#simBenchPosFilters .filter-btn") return posFilterBtns;
    if (sel === "#simBenchSortFilters .sort-btn") return sortFilterBtns;
    return [];
  },
  querySelector: (sel) => {
    if (sel === "#simBenchPosFilters .filter-btn.active")
      return posFilterBtns.find((b) => b.classList.contains("active")) || null;
    if (sel === "#simBenchSortFilters .sort-btn.active")
      return sortFilterBtns.find((b) => b.classList.contains("active")) || null;
    return null;
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

const liverpoolData = JSON.parse(read("data/teams/liverpool.json"));
const botafogoData = JSON.parse(read("data/teams/botafogo.json"));
globalThis.fetch = async (url) => {
  if (String(url).includes("liverpool.json")) {
    return { ok: true, status: 200, json: async () => liverpoolData };
  }
  if (String(url).includes("botafogo.json")) {
    return { ok: true, status: 200, json: async () => botafogoData };
  }
  if (String(url).includes("teamsList.json")) {
    return { ok: true, status: 200, json: async () => [] };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

const appCore = await import("../script/core/appCore.js");
const { createRNG } = await import("../script/core/rng.js");
const { Storage } = await import("../script/core/appStorage.js");
const { openMatchSimulation, SIM_CLOCK_MS_PER_MINUTE } = await import("../script/simulation/simCore.js");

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

function resetTestState(teamName = "Vasco da Gama") {
  memStorage.clear();
  appCore.squad.length = 0;
  appCore.squad.push(
    makeP(1, "GK Titular", "GOL", 81),
    makeP(2, "LE Titular", "LE", 78),
    makeP(3, "ZE Titular", "ZE", 80),
    makeP(4, "ZD Titular", "ZD", 78),
    makeP(5, "LD Titular", "LD", 78),
    makeP(6, "VOL Titular", "VOL", 82),
    makeP(7, "MC Titular", "MC", 80),
    makeP(8, "MEI Cap", "MEI", 83, true),
    makeP(9, "PE Titular", "PE", 79),
    makeP(10, "PD Titular", "PD", 80),
    makeP(11, "CA Titular", "CA", 82),
    makeP(12, "GK Reserva", "GOL", 76),
    makeP(13, "MC Reserva", "MC", 77),
    makeP(14, "CA Reserva", "CA", 79),
  );
  appCore.matchInfo.home = teamName;
  appCore.matchInfo.away = "";
  appCore.matchInfo.tournament = "Amistoso Teste";
  delete appCore.matchInfo.seed;
}

async function runMatchCounted(seed) {
  removeStageCanvas();
  resetTestState("Vasco da Gama");
  await Storage.saveCoachInfo({
    name: "Teste Visual",
    teamName: "Vasco da Gama",
    playstyle: "possession",
    specialty: "4-3-3",
    currentDate: "2024-09-10",
    calendarType: "eu",
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("vasco.json");
  const sim = await openMatchSimulation({ seed, fastDelays: true });
  let ticks = 0;
  let guard = 0;
  while (!sim.getSnapshot().isMatchEnded && guard++ < 120) {
    await sim.stepMinute();
    ticks++;
  }
  const snap = sim.getSnapshot();
  sim.stop();
  return { snap, ticks };
}

async function runMatch(seed, { canvas = false } = {}) {
  if (canvas) installStageCanvas();
  else removeStageCanvas();
  resetTestState("Vasco da Gama");
  await Storage.saveCoachInfo({
    name: "Teste Visual",
    teamName: "Vasco da Gama",
    playstyle: "possession",
    specialty: "4-3-3",
    currentDate: "2024-09-10",
    calendarType: "eu",
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("vasco.json");
  const sim = await openMatchSimulation({ seed, fastDelays: true });
  let guard = 0;
  while (!sim.getSnapshot().isMatchEnded && guard++ < 120) {
    await sim.stepMinute();
  }
  const snap = sim.getSnapshot();
  assert.equal(snap.minute, 90);
  sim.stop();
  return snap;
}

function countSpecials(snap) {
  const goals = snap.homeScore + snap.awayScore;
  const expulsions = snap.logs.filter(
    (e) =>
      e.type === "log-card-red" &&
      /expuls|vermelho|RUA|segundo amarelo|2º amarelo/i.test(e.text) &&
      !/anulad|cancelad/i.test(e.text),
  ).length;
  return { goals, expulsions, total: goals + expulsions };
}

function fakeScheduler() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const id = ++seq;
      timers.set(id, { fn, at: now + ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let bestId = null;
        let bestAt = Infinity;
        for (const [id, t] of timers) {
          if (t.at <= end && t.at < bestAt) {
            bestAt = t.at;
            bestId = id;
          }
        }
        if (bestId === null) break;
        const t = timers.get(bestId);
        timers.delete(bestId);
        now = t.at;
        t.fn();
      }
      now = end;
    },
  };
}

async function heldForMatch(counts) {
  const sched = fakeScheduler();
  const pres = createStagePresenter({ scheduler: sched, getSpeed: () => 1 });
  for (let i = 0; i < counts.goals; i++) {
    const p = pres.present({ kind: "gol", level: LEVEL_SPECIAL, minute: i + 1 }, () => {});
    sched.advance(6000);
    await p;
  }
  for (let i = 0; i < counts.expulsions; i++) {
    const p = pres.present({ kind: "expulso", level: LEVEL_SPECIAL, minute: 50 + i }, () => {});
    sched.advance(6000);
    await p;
  }
  return pres.getStats();
}

test("visual: módulos isolados sem matchRng/Math.random e visualSeed sem importar simCore", () => {
  for (const rel of [
    "script/match/visual/visualSeed.js",
    "script/match/visual/matchEventKinds.js",
    "script/match/visual/presenter.js",
    "script/match/visual/teamColors.js",
    "script/match/visual/stageRenderer.js",
  ]) {
    const src = read(rel);
    assert.equal(/Math\.random/.test(src), false, rel);
    assert.equal(/matchRng/.test(src), false, rel);
  }
  assert.equal(/simCore/.test(read("script/match/visual/visualSeed.js")), false);
  assert.equal(/from\s+["'][^"']*simCore/.test(read("script/match/visual/stageRenderer.js")), false);
});

test("determinismo 424242 (Vasco): com e sem palco/presenter o resultado é idêntico", async () => {
  const semPalcoA = await runMatch(424242, { canvas: false });
  const semPalcoB = await runMatch(424242, { canvas: false });
  assert.deepEqual(semPalcoA, semPalcoB);
  const comPalco = await runMatch(424242, { canvas: true });
  assert.deepEqual(comPalco, semPalcoA);
  removeStageCanvas();
});

test("fiação da postura: trocar o select atualiza userTactics sem clicar em estilo antes", async () => {
  installStageCanvas();
  resetTestState("Vasco da Gama");
  await Storage.saveCoachInfo({
    name: "Teste Visual",
    teamName: "Vasco da Gama",
    playstyle: "possession",
    specialty: "4-3-3",
    currentDate: "2024-09-10",
    calendarType: "eu",
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("vasco.json");
  const sim = await openMatchSimulation({ seed: 424242, fastDelays: true });
  assert.equal(typeof elements.simPostureSelect.onchange, "function", "onchange da postura ligado na abertura");
  elements.simPostureSelect.onchange({ target: { value: "offensive" } });
  let guard = 0;
  while (sim.getSnapshot().minute < 12 && guard++ < 10) {
    await sim.stepMinute();
  }
  const snap = sim.getSnapshot();
  sim.stop();
  removeStageCanvas();
  assert.ok(
    snap.tacticalNotes.some((e) => /Postura ofensiva/.test(e.text)),
    "troca de postura pelo select registrada (userTactics atualizado)",
  );
  assert.ok(!snap.logs.some((e) => /📋/.test(e.text)), "registro tático fora da transmissão");
});

test("velocidade 1x assistível: relógio 90x2400ms + especiais retidos entre 3 e 5 minutos", async (t) => {
  assert.equal(SIM_CLOCK_MS_PER_MINUTE[1], 2400, "1x = 2400ms por minuto de relógio");
  assert.equal(SIM_CLOCK_MS_PER_MINUTE[2], 1200, "2x = 1200ms por minuto de relógio");
  assert.equal(SIM_CLOCK_MS_PER_MINUTE[4], 600, "4x = 600ms por minuto de relógio");
  assert.ok(Math.abs(SIM_CLOCK_MS_PER_MINUTE[1] / SIM_CLOCK_MS_PER_MINUTE[2] - 2) < 0.01);
  assert.ok(Math.abs(SIM_CLOCK_MS_PER_MINUTE[1] / SIM_CLOCK_MS_PER_MINUTE[4] - 4) < 0.01);
  const { snap } = await runMatchCounted(424242);
  const stats = await heldForMatch(countSpecials(snap));
  const totalMs = 90 * SIM_CLOCK_MS_PER_MINUTE[1] + stats.heldMs;
  t.diagnostic(`relogio=${90 * SIM_CLOCK_MS_PER_MINUTE[1]}ms segurado=${stats.heldMs}ms total≈${(totalMs / 1000).toFixed(0)}s`);
  assert.ok(totalMs >= 180000 && totalMs <= 300000, `total 1x fora de 3-5min: ${totalMs}ms`);
});

async function runBotafogo(seed, opts = {}) {
  if (!opts.canvas) removeStageCanvas();
  elements.simOpponentSelect.value = "botafogo.json";
  resetTestState("Vasco da Gama");
  await Storage.saveCoachInfo({
    name: "Teste F1",
    teamName: "Vasco da Gama",
    playstyle: "possession",
    specialty: "4-3-3",
    currentDate: "2024-09-10",
    calendarType: "eu",
    ...(opts.rivalTactics === undefined ? {} : { rivalTactics: opts.rivalTactics }),
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("vasco.json");
  const sim = await openMatchSimulation({ seed, fastDelays: true, ...opts });
  let guard = 0;
  while (!sim.getSnapshot().isMatchEnded && guard++ < 120) {
    await sim.stepMinute();
  }
  const snap = sim.getSnapshot();
  const registers = sim.getLanceRegisters();
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
  return { snap, registers };
}

function countingRng(seed) {
  const base = createRNG(seed);
  const counter = { draws: 0 };
  const wrap = (fn) => (...args) => {
    counter.draws++;
    return fn(...args);
  };
  const rng = {
    seed: base.seed,
    next: wrap(base.next),
    float: wrap(base.float),
    int: wrap(base.int),
    pick: wrap(base.pick),
    chance: wrap(base.chance),
  };
  return { rng, counter };
}

test("F1: snapshot idêntico com e sem o registro de lance ligado (Vasco x Botafogo 424242)", async () => {
  const on = await runBotafogo(424242);
  const off = await runBotafogo(424242, { lanceRegister: false });
  assert.deepEqual(on.snap, off.snap);
  assert.ok(on.registers.length > 0, "registro ligado gera lista");
  assert.equal(off.registers.length, 0, "registro desligado não gera lista");
  assert.ok(Object.isFrozen(on.registers[0]), "registro somente leitura (congelado)");
  assert.ok(Object.isFrozen(on.registers[0].events), "eventos somente leitura (congelados)");
});

test("F1: contagem de sorteios do matchRng igual com e sem o registro", async () => {
  const a = countingRng(424242);
  const runA = await runBotafogo(424242, { rng: a.rng });
  const b = countingRng(424242);
  const runB = await runBotafogo(424242, { rng: b.rng, lanceRegister: false });
  assert.deepEqual(runA.snap, runB.snap);
  assert.equal(a.counter.draws, b.counter.draws);
  assert.ok(a.counter.draws > 0);
});

test("F1: lista coerente — cobertura 1..90 sem buraco, cortes vazios, eventos nos minutos certos", async () => {
  const { snap, registers } = await runBotafogo(424242);
  assert.ok(registers.length >= 20, `registros=${registers.length}`);
  assert.equal(registers[0].from, 0);
  assert.equal(registers.at(-1).to, 90);
  const allowedTypes = new Set([
    "chance", "gol", "defesa", "chute-para-fora", "trave", "escanteio", "var",
    "erro-forcado", "amarelo", "vermelho", "lesao", "exaustao", "narrador",
  ]);
  let golEvents = 0;
  let withChance = 0;
  for (let i = 0; i < registers.length; i++) {
    const r = registers[i];
    if (i > 0) assert.equal(r.from, registers[i - 1].to, `buraco/sobreposição no registro ${i}`);
    const span = r.to - r.from;
    const cut = Boolean(r.whistle);
    assert.ok(span >= (r.stoppage > 0 ? 0 : 1) && span <= 4, `trecho ${r.from}-${r.to} fora de 2-4 (corte=${cut}, stoppage=${r.stoppage})`);
    if (!cut && r.stoppage === 0) assert.ok(span >= 2, `trecho não cortado ${r.from}-${r.to} menor que 2`);
    if (cut) assert.deepEqual(r.events, [], `lance cortado ${r.from}-${r.to} deve ter eventos vazios`);
    assert.equal(typeof r.possession, "number");
    assert.ok(r.tactics && typeof r.tactics.posture === "string" && typeof r.tactics.style === "string");
    if (r.chance.user !== null) withChance++;
    for (const ev of r.events) {
      assert.ok(allowedTypes.has(ev.type), `tipo de evento desconhecido: ${ev.type}`);
      if (ev.type === "gol") golEvents++;
    }
  }
  assert.ok(withChance > 0, "algum lance registrou as chances");
  assert.equal(golEvents, snap.homeScore + snap.awayScore, "eventos de gol = placar final");
  assert.deepEqual(registers.at(-1).score, { user: snap.homeScore, opp: snap.awayScore });
});

test("F1 defesa: lado é o do chute e player é o goleiro, dos dois lados", async () => {
  let defesaDoUsuario = null;
  let defesaDoAdversario = null;
  for (const seed of [424242, 420001, 420003, 420011, 1001, 77777, 2025, 98765]) {
    const { registers } = await runBotafogo(seed);
    for (const r of registers) {
      for (const ev of r.events) {
        if (ev.type !== "defesa") continue;
        if (ev.side === "opp" && !defesaDoUsuario) defesaDoUsuario = ev;
        if (ev.side === "user" && !defesaDoAdversario) defesaDoAdversario = ev;
      }
    }
    if (defesaDoUsuario && defesaDoAdversario) break;
  }
  assert.ok(defesaDoUsuario, "defesa do goleiro do usuário (side opp) encontrada");
  assert.equal(defesaDoUsuario.player, "GK Titular", "player é o goleiro do usuário");
  assert.ok(defesaDoAdversario, "defesa do goleiro adversário (side user) encontrada");
  assert.ok(defesaDoAdversario.player, "player é o goleiro adversário");
  assert.notEqual(defesaDoAdversario.player, "GK Titular");
});

test("calibração: 20 sementes com Vasco — especiais/partida e tempo segurado", async (t) => {
  const seeds = Array.from({ length: 20 }, (_, i) => 420001 + i);
  let totalSpecials = 0;
  let totalHeld = 0;
  let maxHeld = 0;
  let overBudget = 0;
  const rows = [];
  for (const seed of seeds) {
    const snap = await runMatch(seed, { canvas: false });
    const counts = countSpecials(snap);
    const stats = await heldForMatch(counts);
    totalSpecials += counts.total;
    totalHeld += stats.heldMs;
    maxHeld = Math.max(maxHeld, stats.heldMs);
    if (stats.heldMs > HOLD_BUDGET_MS) overBudget += 1;
    rows.push(`${seed}: ${snap.homeScore}x${snap.awayScore} gol=${counts.goals} exp=${counts.expulsions} seg=${(stats.heldMs / 1000).toFixed(1)}s downgrade=${stats.downgraded}`);
  }
  const avgSpecials = totalSpecials / seeds.length;
  const avgHeld = totalHeld / seeds.length;
  t.diagnostic(`média especiais/partida=${avgSpecials.toFixed(2)} média segurado=${(avgHeld / 1000).toFixed(1)}s máx=${(maxHeld / 1000).toFixed(1)}s estouros=${overBudget}`);
  for (const row of rows) t.diagnostic(row);
  assert.ok(avgSpecials >= 2 && avgSpecials <= 9, `média de especiais fora da faixa observada: ${avgSpecials}`);
  assert.ok(maxHeld <= HOLD_BUDGET_MS + 2000, `máx segurado ${maxHeld}ms acima do teto+curta`);
  assert.equal(overBudget, 0);
});

const sleepReal = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openLoopSim(seed, opts = {}) {
  if (!opts.canvas) removeStageCanvas();
  elements.simOpponentSelect.value = "botafogo.json";
  resetTestState("Vasco da Gama");
  await Storage.saveCoachInfo({
    name: "Teste F3",
    teamName: "Vasco da Gama",
    playstyle: "possession",
    specialty: "4-3-3",
    currentDate: "2024-09-10",
    calendarType: "eu",
    ...(opts.rivalTactics === undefined ? {} : { rivalTactics: opts.rivalTactics }),
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("vasco.json");
  return openMatchSimulation({
    seed,
    fastDelays: opts.fastDelays ?? true,
    clockMsPerMinute: opts.clockMsPerMinute,
    ...(opts.rng ? { rng: opts.rng } : {}),
  });
}

function stopAndRestore(sim) {
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
}

async function driveLoopToEnd(sim, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const snap = sim.getSnapshot();
    const state = sim.getClockState();
    if (snap.isMatchEnded && state.ended && state.minute >= 90 && state.stoppage >= snap.secondHalfAdded && !state.buffering) return snap;
    if (
      snap.isHalfTime &&
      !state.ended &&
      elements.startSimBtn.style.display === "block" &&
      elements.startSimBtn.innerText !== "Finalizar e Salvar Resultados"
    ) {
      elements.startSimBtn.onclick?.();
    } else if (state.paused) {
      elements.pauseSimBtn.onclick?.();
    }
    await sleepReal(5);
  }
  throw new Error(`loop do relógio não terminou em ${timeoutMs}ms (minuto=${sim.getSnapshot().minute})`);
}

test("F3: loop visita 1..90 em ordem e snapshot/registros/sorteios igualam o stepMinute instantâneo", async () => {
  const a = countingRng(424242);
  const instant = await runBotafogo(424242, { rng: a.rng });

  const b = countingRng(424242);
  const sim = await openLoopSim(424242, { clockMsPerMinute: 2, rng: b.rng });
  elements.startSimBtn.onclick?.();
  const snap = await driveLoopToEnd(sim);
  const registers = sim.getLanceRegisters();
  const history = sim.getClockHistory();
  stopAndRestore(sim);

  const semApito = (s) => ({
    ...s,
    logs: s.logs.filter((e) => !/Autoriza o árbitro|Rola de novo a bola|Bola rolando de novo/.test(e.text)),
  });
  assert.deepEqual(semApito(snap), semApito(instant.snap));
  assert.deepEqual(registers, instant.registers);
  assert.equal(b.counter.draws, a.counter.draws);
  assert.ok(a.counter.draws > 0);
  assert.deepEqual(history, Array.from({ length: 90 }, (_, i) => i + 1));
});

test("Troca ao vivo: fluxo marca no minuto exibido e na hora, mesmo com o motor à frente", async () => {
  const sim = await openLoopSim(424242, { clockMsPerMinute: 60 });
  elements.startSimBtn.onclick?.();
  let shownAt = null;
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const state = sim.getClockState();
    if (state.minute >= 1 && state.minute < sim.getSnapshot().minute && elements.subInList.innerHTML.includes('data-idx="0"')) {
      tap(elements.subInList, 0);
      tap(elements.subOutList, 10);
      if (elements.confirmSubBtn.disabled === false) {
        shownAt = state.minute;
        elements.confirmSubBtn.onclick();
        break;
      }
      elements.cancelSubSelBtn.onclick?.();
    }
    await sleepReal(3);
  }
  const subs = sim.getSnapshot().substitutions;
  const svg = elements.simFlow.innerHTML;
  const engineMinute = sim.getSnapshot().minute;
  stopAndRestore(sim);
  assert.ok(shownAt !== null, "não achou janela com o relógio atrás do motor");
  assert.ok(engineMinute > shownAt, `motor ${engineMinute}' à frente do relógio ${shownAt}'`);
  assert.equal(subs.length, 1);
  assert.equal(subs[0].minute, shownAt, "troca gravada com o minuto exibido");
  assert.match(svg, new RegExp(`sim-flow-sub" data-minute="${shownAt}" data-side="user"`), "marca no fluxo na hora, no minuto exibido");
});

test("F3: nada do lance aparece antes de b; decisão entra na hora e vale do próximo lance", async () => {
  const sim = await openLoopSim(424242, { clockMsPerMinute: 60 });
  elements.startSimBtn.onclick?.();
  const baseChildren = elements.simLog._children.length;
  let firstTarget = null;
  let walkSamples = 0;
  let decisionDone = false;
  let clockAtDecision = null;
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const state = sim.getClockState();
    const snap = sim.getSnapshot();
    if (firstTarget === null && state.minute < snap.minute) firstTarget = snap.minute;
    if (firstTarget !== null && snap.minute === firstTarget && state.minute < snap.minute) {
      walkSamples++;
      assert.equal(
        elements.simLog._children.length,
        baseChildren,
        "log do lance vazou para a tela antes do relógio chegar em b",
      );
      assert.equal(elements.simScore.innerText, "0 x 0", "placar vazou antes de b");
      assert.equal(
        elements.simTime.innerText,
        `1º tempo · ${state.minute}'`,
        "relógio exibido diverge do clockMinute",
      );
      if (!decisionDone) {
        clockAtDecision = state.minute;
        elements.simPostureSelect.onchange({ target: { value: "offensive" } });
        decisionDone = true;
        const notes = sim.getSnapshot().tacticalNotes;
        assert.match(notes.at(-1)?.text || "", /Postura ofensiva/, "decisão do usuário registrada na hora durante a contagem");
        assert.equal(notes.at(-1).minute, clockAtDecision, "decisão carimbada com o minuto exibido no relógio");
      }
    }
    if (decisionDone && sim.getLanceRegisters().length >= 2) break;
    await sleepReal(3);
  }
  const registers = sim.getLanceRegisters();
  stopAndRestore(sim);
  assert.ok(firstTarget !== null && firstTarget >= 2 && firstTarget <= 4, `primeiro lance a=${firstTarget}`);
  assert.ok(walkSamples >= 3, `amostras durante a caminhada: ${walkSamples}`);
  assert.ok(decisionDone, "decisão foi aplicada durante a contagem");
  assert.equal(registers.length >= 2, true);
  assert.notEqual(registers[0].tactics.posture, "offensive", "lance em contagem mantém a tática do snapshot");
  assert.equal(registers[1].tactics.posture, "offensive", "decisão vale do próximo lance");
});

test("F3: pausar congela o relógio e retomar volta do mesmo minuto", async () => {
  const sim = await openLoopSim(424242, { clockMsPerMinute: 60 });
  elements.startSimBtn.onclick?.();
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const state = sim.getClockState();
    if (state.minute < sim.getSnapshot().minute) break;
    await sleepReal(3);
  }
  elements.pauseSimBtn.onclick?.();
  const frozenClock = sim.getClockMinute();
  const frozenInternal = sim.getSnapshot().minute;
  await sleepReal(220);
  assert.ok(frozenClock < frozenInternal, "pausa aplicada com o relógio ainda caminhando");
  assert.equal(sim.getClockMinute(), frozenClock, "relógio andou com o jogo pausado");
  assert.equal(sim.getSnapshot().minute, frozenInternal, "motor avançou com o jogo pausado");
  elements.pauseSimBtn.onclick?.();
  const resumeDeadline = Date.now() + 5000;
  while (Date.now() < resumeDeadline && sim.getClockMinute() <= frozenClock) {
    await sleepReal(3);
  }
  assert.ok(sim.getClockMinute() > frozenClock, "relógio não retomou do minuto parado");
  stopAndRestore(sim);
});

test("F3: trocar para 4x no meio do minuto acelera o minuto em andamento", async () => {
  const sim = await openLoopSim(424242, { clockMsPerMinute: 120 });
  elements.startSimBtn.onclick?.();
  const firstDeadline = Date.now() + 8000;
  while (Date.now() < firstDeadline && sim.getClockMinute() < 1) {
    await sleepReal(2);
  }
  assert.equal(sim.getClockMinute(), 1);
  const t1 = Date.now();
  speedBtns[2].onclick?.();
  const secondDeadline = Date.now() + 5000;
  while (Date.now() < secondDeadline && sim.getClockMinute() < 2) {
    await sleepReal(2);
  }
  const delta = Date.now() - t1;
  assert.equal(sim.getClockMinute(), 2);
  assert.ok(delta < 70, `minuto seguinte levou ${delta}ms após ir para 4x (esperado ~30ms, sem troca seria ~120ms)`);
  stopAndRestore(sim);
});

test("F3: especial segura o relógio em b e Pular libera o próximo lance", async () => {
  installStageCanvas();
  const sim = await openLoopSim(424242, {
    canvas: true,
    fastDelays: false,
    clockMsPerMinute: 40,
  });
  speedBtns[2].onclick?.();
  elements.startSimBtn.onclick?.();
  let held = null;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline && !held) {
    const state = sim.getClockState();
    const snap = sim.getSnapshot();
    if (state.paused && snap.minute !== 45) {
      elements.pauseSimBtn.onclick?.();
    } else if (state.holdingSpecial && snap.minute < 45) {
      held = { minute: snap.minute, clock: state.minute };
    }
    await sleepReal(10);
  }
  assert.ok(held, `nenhum especial segurou antes dos 45' (minuto=${sim.getSnapshot().minute})`);
  assert.equal(held.clock, held.minute, "relógio parado em b durante o especial");
  await sleepReal(300);
  assert.equal(sim.getSnapshot().minute, held.minute, "motor avançou durante o especial");
  assert.equal(sim.getClockMinute(), held.clock, "relógio andou durante o especial");

  elements.simStageSkip.onclick?.();
  const skipDeadline = Date.now() + 8000;
  while (Date.now() < skipDeadline && sim.getSnapshot().minute <= held.minute) {
    if (sim.getClockState().paused) elements.pauseSimBtn.onclick?.();
    await sleepReal(10);
  }
  assert.ok(sim.getSnapshot().minute > held.minute, "próximo lance não começou após Pular");
  stopAndRestore(sim);
  removeStageCanvas();
});

test("Banco: troca confirmada no meio de um lance fica marcada e vale quando o lance termina", async () => {
  // O motor anda à frente do relógio e para dentro do lance (escanteio, VAR) com a
  // escalação travada. Pausado ou não, o Confirmar aceita: a troca entra na fila
  // e só é aplicada quando o lance termina (antes ficava apagado para sempre).
  // Semente escolhida com o rival sem estilo de jogo: o cenário depende dela.
  const sim = await openLoopSim(424242, { fastDelays: false, clockMsPerMinute: 40, rivalTactics: false });
  speedBtns[2].onclick?.();
  elements.startSimBtn.onclick?.();
  const titleAt = (i) => elements.simMiniPitch.innerHTML.match(new RegExp(`data-idx="${i}"[^>]*title="([^"]+)"`))?.[1] || "";
  const nameAt = (i) => titleAt(i).split(" · ")[0];
  let tries = 0;
  let blocked = 0;
  let queued = null;
  let applied = false;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline && sim.getSnapshot().minute < 88 && !applied) {
    if (sim.getClockState().paused) elements.pauseSimBtn.onclick?.();
    await sleepReal(15);
    if (queued) {
      // Marcada: continua igual até o fim do lance, depois troca.
      if (nameAt(10) === queued.b && nameAt(8) === queued.a) applied = true;
      continue;
    }
    if (sim.getClockState().paused) continue;
    elements.pauseSimBtn.onclick?.();
    tries++;
    tap(elements.subOutList, 10);
    tap(elements.subOutList, 8);
    if (elements.confirmSubBtn.disabled) blocked++;
    else {
      const [a, b] = [nameAt(10), nameAt(8)];
      elements.confirmSubBtn.onclick();
      if (/sim-pending/.test(elements.simMiniPitch.innerHTML)) {
        assert.equal(nameAt(10), a, "troca marcada não pode valer antes do fim do lance");
        assert.match(elements.simTacticsNote.innerHTML, /entra quando o lance terminar/);
        queued = { a, b };
      } else {
        assert.equal(nameAt(10), b, "fora de lance a troca vale na hora");
        tap(elements.subOutList, 10);
        tap(elements.subOutList, 8);
        elements.confirmSubBtn.onclick(); // desfaz para tentar de novo dentro de um lance
      }
    }
    elements.cancelSubSelBtn.onclick?.();
    elements.pauseSimBtn.onclick?.();
  }
  stopAndRestore(sim);
  assert.equal(blocked, 0, `Confirmar apagado em ${blocked} de ${tries} pausas`);
  assert.ok(queued, `nenhuma pausa caiu dentro de um lance (${tries} pausas)`);
  assert.ok(applied, "a troca marcada não foi aplicada quando o lance terminou");
});

test("F4: snapshot e contagem de sorteios idênticos com e sem o campo de território (Vasco x Botafogo 424242)", async () => {
  const semCampo = countingRng(424242);
  const sem = await runBotafogo(424242, { rng: semCampo.rng });

  installStageCanvas();
  const comCampo = countingRng(424242);
  const com = await runBotafogo(424242, { rng: comCampo.rng, canvas: true });
  removeStageCanvas();

  assert.deepEqual(com.snap, sem.snap);
  assert.deepEqual(com.registers, sem.registers);
  assert.equal(comCampo.counter.draws, semCampo.counter.draws);
  assert.ok(semCampo.counter.draws > 0);
});

test("substituição: destaque sobrevive a pausa e filtro; filtro sem reservas mostra estado vazio explícito", async () => {
  const html = read("index.html");
  const gameView = html.slice(html.indexOf('id="simGameView"'), html.indexOf('id="simBenchView"'));
  const benchView = html.slice(html.indexOf('id="simBenchView"'), html.indexOf("Modo Liga"));
  assert.doesNotMatch(gameView, /simMiniPitch|simStage/, "nenhum campo na tela do jogo");
  assert.match(benchView, /id="simMiniPitch"/, "mini-campo só no Banco");
  assert.match(html, /id="subOutList"/, "lista de titulares substitui o mini-campo");

  removeStageCanvas();
  elements.simOpponentSelect.value = "botafogo.json";
  resetTestState("Vasco da Gama");
  await Storage.saveCoachInfo({
    name: "Teste Subs",
    teamName: "Vasco da Gama",
    playstyle: "possession",
    specialty: "4-3-3",
    currentDate: "2024-09-10",
    calendarType: "eu",
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("vasco.json");
  const sim = await openMatchSimulation({ seed: 424242, fastDelays: true });

  const clickItem = (list, idx) =>
    list.onclick?.({
      target: {
        closest: () => ({
          dataset: { idx: String(idx) },
          classList: { contains: () => false },
        }),
      },
    });
  const benchSelected = new RegExp(`class="sub-list-item selected[^"]*" data-idx="2"`);
  const outSelected = new RegExp(`class="sub-list-item selected[^"]*" data-idx="8"`);

  clickItem(elements.subInList, 2);
  assert.match(elements.subInList.innerHTML, benchSelected, "reserva destacado ao selecionar");
  clickItem(elements.subOutList, 8);
  assert.match(elements.subOutList.innerHTML, outSelected, "titular destacado ao selecionar");
  assert.equal(elements.confirmSubBtn.disabled, false, "confirmar habilitado com os dois lados");

  elements.pauseSimBtn.onclick?.();
  elements.pauseSimBtn.onclick?.();
  assert.match(elements.subInList.innerHTML, benchSelected, "reserva continua destacado após pausar/retomar");
  assert.match(elements.subOutList.innerHTML, outSelected, "titular continua destacado após pausar/retomar");

  const defBtn = posFilterBtns.find((b) => b.dataset.pos === "DEF");
  defBtn.onclick?.();
  assert.ok(defBtn.classList.contains("active"), "filtro DEF visível como ativo");
  assert.match(elements.subInList.innerHTML, benchSelected, "selecionado fixado mesmo fora do filtro");
  assert.match(elements.subInList.innerHTML, /fora do filtro/);
  assert.match(elements.subInList.innerHTML, /Nenhum reserva em defesa/, "filtro sem reservas mostra estado explícito");
  assert.match(elements.subOutList.innerHTML, outSelected, "titular continua destacado após trocar o filtro");

  posFilterBtns[0].onclick?.();
  assert.match(elements.subInList.innerHTML, benchSelected);
  assert.doesNotMatch(elements.subInList.innerHTML, /fora do filtro|Nenhum reserva/);

  clickItem(elements.subInList, 2);
  clickItem(elements.subOutList, 9);
  assert.match(elements.subOutList.innerHTML, /class="sub-list-item\s+swap-target" data-idx="9"/, "segundo titular fica destacado, sem trocar ainda");
  assert.match(elements.subOutList.innerHTML, outSelected, "primeiro titular segue selecionado até confirmar");
  assert.match(elements.simSubPreview.innerHTML, /Troca de posição/, "prévia da troca de posição antes de aplicar");
  assert.equal(elements.confirmSubBtn.innerText, "Confirmar troca de posição");
  elements.confirmSubBtn.onclick();
  assert.doesNotMatch(elements.subOutList.innerHTML, /sub-list-item selected|swap-target/, "confirmar a troca de posição limpa a seleção");

  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

async function openVascoSubs(formation = "4-3-3") {
  removeStageCanvas();
  elements.simOpponentSelect.value = "botafogo.json";
  resetTestState("Vasco da Gama");
  await Storage.saveCoachInfo({
    name: "Teste F2", teamName: "Vasco da Gama", playstyle: "possession", specialty: "4-3-3",
    currentDate: "2024-09-10", calendarType: "eu",
  });
  await Storage.setCurrentFormation(formation);
  await Storage.setCurrentTeamFile("vasco.json");
  return openMatchSimulation({ seed: 424242, fastDelays: true });
}
const tap = (list, idx, classes = []) =>
  list.onclick?.({
    target: { closest: () => ({ dataset: { idx: String(idx) }, classList: { contains: (c) => classes.includes(c) } }) },
  });
const benchIdxOf = (name) => {
  const m = elements.subInList.innerHTML.match(new RegExp(`data-idx="(\\d+)"[^>]*title="${name}[^"]*"`));
  return m ? Number(m[1]) : -1;
};

test("F2: troca antes do apito é livre — não consome, não queima e permite volta; capitão não passa sozinho", async () => {
  const sim = await openVascoSubs();
  assert.match(elements.subOutList.innerHTML, /data-idx="7"[\s\S]*?MEI Cap[\s\S]*?title="Capitão"/, "MEI Cap começa capitão");
  const mcIdx = benchIdxOf("MC Reserva");
  tap(elements.subInList, mcIdx);
  tap(elements.subOutList, 7);
  assert.match(elements.simSubPreview.innerHTML, /Ajuste antes do apito/);
  assert.match(elements.simSubPreview.innerHTML, /é o capitão/);
  elements.confirmSubBtn.onclick();
  assert.equal(elements.simSubsLeft.innerText, 0, "antes do apito não consome substituição");
  assert.doesNotMatch(elements.subInList.innerHTML, /disabled-sub|substituído/, "quem saiu não fica marcado como substituído");
  assert.doesNotMatch(elements.subOutList.innerHTML, /title="Capitão"/, "braçadeira não passa sozinha");
  assert.match(elements.simSubPreview.innerHTML, /Sem capitão em campo/);
  const logs = sim.getSnapshot().tacticalNotes.map((e) => e.text).join("\n");
  assert.match(logs, /Escalação: MC Reserva no lugar de MEI Cap \(antes do apito, não conta troca\)\. MEI Cap era o capitão/);

  // Quem saiu antes do apito pode voltar.
  tap(elements.subInList, benchIdxOf("MEI Cap"));
  tap(elements.subOutList, 7);
  elements.confirmSubBtn.onclick();
  assert.match(elements.subOutList.innerHTML, /MEI Cap/, "MEI Cap volta ao time");
  assert.equal(elements.simSubsLeft.innerText, 0);

  // Capitão por escolha: titular + Passar a braçadeira.
  tap(elements.subOutList, 10);
  assert.match(elements.simSubPreview.innerHTML, /data-make-captain/);
  elements.simSubPreview.onclick({ target: { dataset: { makeCaptain: "1" } } });
  assert.match(elements.subOutList.innerHTML, /data-idx="10"[\s\S]*?title="Capitão"/, "capitão escolhido pelo treinador");
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

test("Contador de trocas conta as usadas: sem toques chega ao intervalo 0/5, uma troca vira 1/5", async () => {
  const sim = await openVascoSubs();
  elements.startSimBtn.onclick();
  let guard = 0;
  while (sim.getSnapshot().minute < 45 && guard++ < 60) await sim.stepMinute();
  assert.equal(sim.getSnapshot().minute, 45);
  assert.equal(elements.simSubsLeft.innerText, 0);
  assert.equal(elements.simTabBenchSubs.innerText, "0/5 trocas");
  assert.doesNotMatch(elements.simSubPreview.innerHTML, /Limite/);
  tap(elements.subInList, benchIdxOf("CA Reserva"));
  tap(elements.subOutList, 10);
  elements.confirmSubBtn.onclick();
  assert.equal(elements.simTabBenchSubs.innerText, "1/5 trocas");
  assert.equal(sim.getSnapshot().substitutions.length, 1);
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

test("Banco pausa a partida e voltar retoma; pausado na mão continua pausado", async () => {
  const sim = await openVascoSubs();
  elements.startSimBtn.onclick();
  for (let i = 0; i < 3; i++) await sim.stepMinute();
  assert.equal(sim.getClockState().paused, false);
  elements.simTabBenchBtn.onclick();
  assert.equal(sim.getClockState().paused, true, "abrir o Banco pausa");
  assert.match(elements.simTime.innerText, /^Pausado · \d+'$/);
  elements.simBackToGameBtn.onclick();
  assert.equal(sim.getClockState().paused, false, "voltar ao jogo retoma");
  elements.pauseSimBtn.onclick();
  elements.simTabBenchBtn.onclick();
  elements.simBackToGameBtn.onclick();
  assert.equal(sim.getClockState().paused, true, "pausa feita na mão não é desfeita pelo Banco");
  // Cartões SAI / ENTRA mostram a escolha.
  elements.simTabBenchBtn.onclick();
  tap(elements.subOutList, 10);
  tap(elements.subInList, benchIdxOf("CA Reserva"));
  assert.match(elements.simSwapOut.innerHTML, /Sai[\s\S]*CA Titular/);
  assert.match(elements.simSwapIn.innerHTML, /Entra[\s\S]*CA Reserva/);
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

test("F2: depois do apito a troca consome, queima quem sai e explica ao clicar nele", async () => {
  const sim = await openVascoSubs();
  elements.startSimBtn.onclick();
  await sim.stepMinute();
  const caIdx = benchIdxOf("CA Reserva");
  tap(elements.subInList, caIdx);
  tap(elements.subOutList, 10);
  elements.confirmSubBtn.onclick();
  assert.equal(elements.simSubsLeft.innerText, 1, "troca ao vivo consome");
  const outIdx = benchIdxOf("CA Titular");
  assert.ok(outIdx >= 0);
  tap(elements.subInList, outIdx, ["disabled-sub"]);
  assert.match(elements.simSubPreview.innerHTML, /já foi substituído nesta partida: pela regra, quem sai não volta/);
  assert.equal(elements.confirmSubBtn.disabled, true);
  // Cancelar seleção visível e funcional.
  tap(elements.subOutList, 3);
  assert.equal(elements.cancelSubSelBtn.disabled, false);
  elements.cancelSubSelBtn.onclick();
  assert.doesNotMatch(elements.subOutList.innerHTML, /sub-list-item selected/);
  assert.equal(elements.cancelSubSelBtn.disabled, true);
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

test("F2: trocar formação e voltar devolve as posições; ida avisa o remanejamento; tática contraditória alerta", async () => {
  const sim = await openVascoSubs();
  const order = () => [...elements.subOutList.innerHTML.matchAll(/title="([^"]+)"/g)].map((m) => m[1]).filter((t) => !/Capitão|Amarelado|Lesionado/.test(t));
  const before = order();
  elements.simFormationSelect.onchange({ target: { value: "3-5-2" } });
  assert.match(elements.simTacticsWarning.innerHTML, /Remanejamento no 3-5-2/);
  assert.match(elements.simTacticsWarning.innerHTML, /Voltar ao 4-3-3 devolve as posições/);
  elements.simFormationSelect.onchange({ target: { value: "4-3-3" } });
  assert.deepEqual(order(), before, "voltar ao 4-3-3 devolve cada jogador à posição original");
  assert.equal(elements.simTacticsWarning.style.display, "none");

  elements.simPostureSelect.onchange({ target: { value: "offensive" } });
  assert.equal(elements.simTacticsWarning.style.display, "none", "posse + ofensiva não contradiz");
  elements.simRhythmSelect.onchange({ target: { value: "high" } });
  assert.match(elements.simTacticsWarning.innerHTML, /Posse com ritmo alto/, "contradição alerta");
  elements.startSimBtn.onclick();
  await sim.stepMinute();
  assert.ok(sim.getSnapshot().minute > 0, "alerta não bloqueia o jogo");
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

test("F3: estatística bate com a narração (escanteio, impedimento, cartão) e narrador sem número zerado", async () => {
  for (const seed of [424242, 1001, 2025, 98765, 77777]) {
    const { snap } = await runBotafogo(seed);
    const at = (re) => new Set(snap.logs.filter((e) => re.test(e.text)).map((e) => e.minute));
    const homeCornerMinutes = new Set([...at(/Escanteio para o nosso time!/), ...at(/vai pra escanteio/)]);
    assert.equal(snap.stats.homeCorners, homeCornerMinutes.size, `escanteios do usuário narrados = contados (semente ${seed})`);
    const offs = (team) => snap.logs.filter((e) => e.text.startsWith(`🚩 Impedimento: bandeira levantada no ataque do ${team}`)).length;
    assert.equal(snap.stats.homeOffsides, offs("Vasco da Gama"), `impedimento só com evento (semente ${seed})`);
    assert.equal(snap.stats.awayOffsides, offs("Botafogo"), `impedimento só com evento (semente ${seed})`);
    const cardLogs = snap.logs.filter((e) => e.type === "log-card-yellow" || e.type === "log-card-red").length;
    assert.ok(cardLogs >= snap.homeCards.length + snap.awayCards.length, `cartão contado tem narração (semente ${seed})`);
    for (const e of snap.logs.filter((x) => /Narrador:/.test(x.text))) {
      assert.doesNotMatch(e.text, /(^|\D)0 (faltas|desarmes|cruzamentos|impedimentos|finalizações|passes)\b/, `narrador sem número zerado: ${e.text}`);
    }
    assert.ok(!snap.logs.some((e) => /📋/.test(e.text)), "registro tático fora da transmissão");
  }
});

test("F3: placar pelo mando, artilheiros e cartões com minuto, xG em formato único, barras neutras", async () => {
  removeStageCanvas();
  elements.simOpponentSelect.value = "botafogo.json";
  resetTestState("Vasco da Gama");
  await Storage.saveCoachInfo({
    name: "Teste F3", teamName: "Vasco da Gama", playstyle: "possession", specialty: "4-3-3",
    currentDate: "2024-09-10", calendarType: "eu",
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("vasco.json");
  const sim = await openMatchSimulation({ seed: 424242, fastDelays: true, userHome: false });
  assert.equal(elements.simHomeTeam.innerText, "Botafogo", "mandante à esquerda");
  assert.equal(elements.simAwayTeam.innerText, "Vasco da Gama");
  assert.match(elements.simRefereeName.innerText, /\S/, "árbitro preenchido (rótulo no HTML)");
  assert.equal(elements.simTime.innerText, "1º tempo · 0'", "relógio no formato único desde a abertura");
  let guard = 0;
  while (!sim.getSnapshot().isMatchEnded && guard++ < 120) await sim.stepMinute();
  const snap = sim.getSnapshot();
  assert.equal(elements.simScore.innerText, `${snap.awayScore} x ${snap.homeScore}`, "placar mandante primeiro");
  const scorersLeft = elements.simHomeScorers.innerHTML;
  const scorersRight = elements.simAwayScorers.innerHTML;
  for (const name of snap.awayScorers) assert.match(scorersLeft, new RegExp(`${name} \\d+(\\+\\d+)?'`), "gol do mandante com minuto");
  for (const name of snap.homeScorers) assert.match(scorersRight, new RegExp(`${name} \\d+(\\+\\d+)?'`), "gol do visitante com minuto");
  // Cartões saem do placar (maquete) e ficam na linha do tempo, com minuto.
  for (const c of snap.homeCards) assert.match(elements.simTimeline.innerHTML, new RegExp(`<div class="mx-tlr">(?:(?!</div>).)*${c.name}(?:(?!</div>).)*\\d+(\\+\\d+)?'|<div class="mx-tlr">(?:(?!</div>).)*\\d+(\\+\\d+)?'(?:(?!</div>).)*${c.name}`), "cartão com minuto na linha do tempo");
  assert.match(elements.statXG.innerHTML, /<span class="sim-stat-num">\d+,\d\d<\/span>[\s\S]*<span class="sim-stat-num">\d+,\d\d<\/span>/, "xG com duas casas e vírgula no painel");
  // Rodada 2, A3: em toda linha seu time em verde e o adversário em prata; aqui o
  // usuário é visitante, então o adversário (mandante) fica à esquerda.
  for (const id of ["statShots", "statFouls", "statCards", "statOffsides"]) {
    assert.match(elements[id].innerHTML, /sim-stat-bar empty"><\/span>|sim-stat-seg opp[\s\S]*sim-stat-seg user/, `${id}: mandante (adversário) à esquerda em prata`);
  }
  assert.equal(elements.simTime.innerText, `Encerrado · 90+${snap.secondHalfAdded}'`);
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

test("mini-campo do Banco: 11 titulares pela formação, clique seleciona com o mesmo destaque dos cards", async () => {
  const sim = await openVascoSubs();
  const nodes = [...elements.simMiniPitch.innerHTML.matchAll(/data-idx="(\d+)"[^>]*title="([^"]+)" style="left: ([\d.]+)%; top: ([\d.]+)%;"/g)];
  assert.equal(nodes.length, 11, "11 titulares no campo");
  const top = (name) => Number(nodes.find((n) => n[2].startsWith(name))[4]);
  assert.ok(top("GK Titular") > top("ZE Titular") && top("ZE Titular") > top("CA Titular"), "goleiro embaixo, defesa no meio, ataque em cima");
  assert.match(nodes.find((n) => n[2].startsWith("CA Titular"))[2], /· CA$/, "nome e posição no título");
  tap(elements.simMiniPitch, 10);
  assert.match(elements.simMiniPitch.innerHTML, /class="sub-list-item sim-mini-node selected"[^>]*data-idx="10"/, "destaque no campo");
  assert.match(elements.subOutList.innerHTML, /class="sub-list-item selected[^"]*" data-idx="10"/, "mesma seleção no card");
  elements.simFormationSelect.onchange({ target: { value: "3-5-2" } });
  const after = [...elements.simMiniPitch.innerHTML.matchAll(/data-idx="\d+"/g)].length;
  assert.equal(after, 11, "campo redesenhado na nova formação");
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

test("mini-campo: arrastar deixa a formação torta sem quebrar clique; formação no seletor arruma", async () => {
  const sim = await openVascoSubs();
  const spot = (idx) => elements.simMiniPitch.innerHTML.match(new RegExp(`data-idx="${idx}"[^>]*style="left: ([\\d.]+)%; top: ([\\d.]+)%;"`)).slice(1).map(Number).join(",");
  const target = (idx) => ({ closest: () => ({ dataset: { idx: String(idx) }, classList: { contains: () => false } }) });
  const drag = (idx, x, y) => {
    elements.simMiniPitch.onpointerdown({ target: target(idx), clientX: 0, clientY: 0, pointerId: 1 });
    elements.simMiniPitch.onpointermove({ clientX: x, clientY: y });
    elements.simMiniPitch.onpointerup({ clientX: x, clientY: y });
    elements.simMiniPitch.onclick({ target: target(idx) });
  };
  const original = spot(1);
  drag(1, 50, 30);
  assert.equal(spot(1), "50,30", "lateral arrastado para o meio-campo");
  assert.doesNotMatch(elements.simMiniPitch.innerHTML, /class="sub-list-item selected/, "soltar não seleciona");
  tap(elements.simMiniPitch, 1);
  assert.match(elements.subOutList.innerHTML, /class="sub-list-item selected[^"]*" data-idx="1"/, "toque sem arrastar seleciona");
  elements.simFormationSelect.onchange({ target: { value: "4-4-2" } });
  elements.simFormationSelect.onchange({ target: { value: "4-3-3" } });
  assert.equal(spot(1), original, "selecionar formação devolve à posição da formação");
  drag(1, 50, 30);
  elements.simArrangeBtn.onclick();
  assert.equal(spot(1), original, "Arrumar devolve o arrastado sem trocar de formação");
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

test("A1: campinho com nota ao vivo e símbolos; substituições no snapshot dos dois lados, com minuto", async () => {
  const sim = await openVascoSubs();
  elements.startSimBtn.onclick();
  await sim.stepMinute();
  tap(elements.subInList, benchIdxOf("CA Reserva"));
  tap(elements.subOutList, 10);
  elements.confirmSubBtn.onclick();
  for (let i = 0; i < 200 && !sim.getSnapshot().isMatchEnded; i++) {
    if (sim.getSnapshot().isHalfTime && elements.startSimBtn.style.display === "block" && /2º Tempo/.test(elements.startSimBtn.innerText)) elements.startSimBtn.onclick?.();
    await sim.stepMinute();
  }
  const snap = sim.getSnapshot();
  const home = snap.substitutions.filter((s) => s.side === "home");
  const away = snap.substitutions.filter((s) => s.side === "away");
  assert.equal(home.length, 1);
  assert.equal(home[0].outName, "CA Titular");
  assert.equal(home[0].inName, "CA Reserva");
  assert.ok(Number.isFinite(home[0].minute) && home[0].minute >= 1);
  // Nesta corrida com troca aos 4', o único esgotamento do rival só aconteceria aos 92' (bloqueado).
  for (const s of away) assert.ok(s.minute >= 55 && s.minute < 90 && s.outName && s.inName);
  const pitch = elements.simMiniPitch.innerHTML;
  assert.match(pitch, new RegExp(`data-sym-idx="10">(?:(?!sim-mini-name)[^])*?sim-sym-sub" title="Saiu CA Titular, entrou CA Reserva ${home[0].minute}&#39;"`));
  // Cada gol conta: gols do mesmo jogador viram uma bola com o número e todos os minutos.
  const goalSyms = [...pitch.matchAll(/sim-sym-goal" title="Gols? \d+&#39;(?:, \d+&#39;)*" aria-label="[^"]*" data-count="(\d+)"><svg/g)]
    .reduce((n, m) => n + Number(m[1]), 0);
  assert.equal(goalSyms, snap.homeScorers.length, "cada gol do time aparece na bola do autor, com minuto");
  assert.equal((pitch.match(/class="sim-mini-note"/g) || []).length, 11 - (pitch.match(/expelled-player/g) || []).length);
  assert.match(pitch, /class="sim-mini-note"[^>]*style="background: var\(--perf-(blue|green|yellow|orange|red)\);"/);
  sim.stop();
  const { snap: botSnap } = await runBotafogo(424242);
  const botAway = botSnap.substitutions.filter((s) => s.side === "away");
  assert.ok(botAway.length >= 1, "o adversário também troca e fica registrado");
  for (const s of botAway) assert.ok(s.minute >= 55 && s.minute < 90 && s.outName && s.inName);
  elements.simOpponentSelect.value = "liverpool.json";
});

test("A2: Auto-escalar só reorganiza os 11 sem gastar troca; arrastar reserva sobre titular prepara a troca; painel do tocado", async () => {
  const sim = await openVascoSubs();
  elements.startSimBtn.onclick();
  await sim.stepMinute();
  const titleAt = (i) => elements.simMiniPitch.innerHTML.match(new RegExp(`data-idx="${i}"[^>]*title="([^"]+)"`))?.[1];
  // Troca de posição CA ↔ PE (não conta substituição) e Auto-escalar devolve cada um.
  tap(elements.subOutList, 10);
  tap(elements.subOutList, 8);
  elements.confirmSubBtn.onclick();
  assert.match(titleAt(10), /^PE Titular/);
  elements.simAutoPickBtn.onclick();
  assert.match(titleAt(10), /^CA Titular · CA$/, "Auto-escalar põe o CA de volta no CA");
  assert.match(titleAt(8), /^PE Titular · PE$/);
  assert.equal(elements.simSubsLeft.innerText, 0, "Auto-escalar não gasta substituição");
  assert.equal(sim.getSnapshot().substitutions.length, 0);

  // Painel do jogador tocado: dois fortes e posição ocupada contra a natural.
  tap(elements.subOutList, 6);
  assert.match(elements.simSwapOut.innerHTML, /Sai[\s\S]*VOL Titular/, "quem foi tocado aparece no cartão SAI");
  assert.doesNotMatch(elements.simSubPreview.innerHTML, /Titular escolhido/);
  assert.match(elements.simSubPreview.innerHTML, /Fortes: [A-ZÁ-Ú][\p{L} ]{3,} \d+ · [A-ZÁ-Ú][\p{L} ]{3,} \d+/u);
  assert.match(elements.simSubPreview.innerHTML, /Ocupa MC, natural VOL: fora de posição/);
  elements.cancelSubSelBtn.onclick();

  // Arrastar um reserva sobre um titular do campinho deixa o Confirmar troca pronto.
  const caRes = benchIdxOf("CA Reserva");
  const node = (idx) => ({ dataset: { idx: String(idx) }, classList: { contains: () => false, add() {}, remove() {} } });
  elements.subInList.ondragstart({ target: { closest: () => node(caRes) } });
  elements.simMiniPitch.ondrop({ target: { closest: () => node(10) }, preventDefault() {} });
  // A troca preparada aparece nos cartões SAI/ENTRA (o quadro de texto só traz avisos).
  assert.match(elements.simSwapOut.innerHTML, /Sai[\s\S]*CA Titular/);
  assert.match(elements.simSwapIn.innerHTML, /Entra[\s\S]*CA Reserva/);
  assert.doesNotMatch(elements.simSubPreview.innerHTML, /Pronto: sai/);
  assert.equal(elements.confirmSubBtn.disabled, false, "Confirmar troca habilitado");
  elements.confirmSubBtn.onclick();
  assert.equal(elements.simSubsLeft.innerText, 1, "a troca em si segue sendo substituição");
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});

test("Banco: tática salva na Prancheta aparece selecionada no seletor Formação", async () => {
  const name = "Minha Tática";
  const { getTacticalPositions } = await import("../script/simulation/simTactics.js");
  appCore.formations[name] = getTacticalPositions("4-3-3", appCore.formations).map((s) => ({ t: s.y, l: s.x }));
  elements.simFormationSelect._children.length = 0;
  try {
    const sim = await openVascoSubs(name);
    const opts = elements.simFormationSelect._children.filter((o) => o.value === name);
    assert.equal(opts.length, 1, "uma opção para a tática salva");
    assert.equal(elements.simFormationSelect.value, name);
    sim.stop();
  } finally {
    delete appCore.formations[name];
    elements.simOpponentSelect.value = "liverpool.json";
  }
});

test("A2: Salvar tática não mexe na partida em curso e grava no formato da Prancheta ao fechar", async () => {
  try {
    const sim = await openVascoSubs();
    elements.startSimBtn.onclick();
    await sim.stepMinute();
    const name = (await Storage.getCurrentFormation?.()) || "4-3-3";
    const before = JSON.stringify(appCore.formations);
    const lineupIds = appCore.squad.slice(0, 11).map((p) => p.id);
    ["customModal", "customModalMessage", "customModalInput", "customModalOk", "customModalCancel"].forEach((id) => {
      elements[id] = makeEl(id, id === "customModalInput" ? "input" : "div");
    });
    // Durante um lance a ferramenta fica travada; avança até o lance terminar.
    let saving = null;
    for (let i = 0; i < 30 && !elements.customModalOk.onclick; i++) {
      saving = elements.simSaveTacticBtn.onclick();
      for (let k = 0; k < 5 && !elements.customModalOk.onclick; k++) await new Promise((r) => setTimeout(r, 0));
      if (!elements.customModalOk.onclick) await sim.stepMinute();
    }
    assert.match(elements.customModalMessage.innerHTML, /Grava ao fim desta partida/);
    elements.customModalOk.onclick();
    await saving;
    assert.equal(JSON.stringify(appCore.formations), before, "durante a partida o motor segue com a tática de antes");
    assert.deepEqual(appCore.squad.slice(0, 11).map((p) => p.id), lineupIds, "elenco só muda ao fechar");
    sim.stop();
    const saved = appCore.formations[name];
    assert.equal(saved.length, 11, "11 vagas {t, l}");
    assert.ok(saved.every((slot) => Number.isFinite(slot.t) && Number.isFinite(slot.l)));
    const stored = await Storage.getTactics();
    assert.deepEqual(stored[name], saved, "futTactics gravado igual ao da memória");
    assert.deepEqual(appCore.squad.slice(0, 11).map((p) => p.status), Array(11).fill("titular"));
    assert.equal(await Storage.getCurrentFormation(), name);
  } finally {
    ["customModal", "customModalMessage", "customModalInput", "customModalOk", "customModalCancel"].forEach((id) => delete elements[id]);
    elements.simOpponentSelect.value = "liverpool.json";
  }
});

test("Apito do fim do tempo usa o minuto real: nunca abaixo do lance anterior (45+x, 90+x)", async () => {
  const val = (label) => String(label).replace("'", "").split("+").reduce((a, b) => a + Number(b), 0);
  let sawAdded = false;
  for (const seed of [424242, 1, 7, 99, 2024]) {
    removeStageCanvas();
    elements.simOpponentSelect.value = "botafogo.json";
    resetTestState("Vasco da Gama");
    await Storage.saveCoachInfo({ name: "Teste", teamName: "Vasco da Gama", playstyle: "possession", specialty: "4-3-3", currentDate: "2024-09-10", calendarType: "eu" });
    await Storage.setCurrentFormation("4-3-3");
    await Storage.setCurrentTeamFile("vasco.json");
    const sim = await openMatchSimulation({ seed, fastDelays: true });
    let guard = 0;
    while (!sim.getSnapshot().isMatchEnded && guard++ < 120) await sim.stepMinute();
    const logs = sim.getSnapshot().logs;
    sim.stop();
    logs.forEach((e, i) => {
      if (!/Fim do primeiro tempo|Fim de Papo/.test(e.text) || i === 0) return;
      const prev = logs[i - 1];
      if (/\+/.test(e.minuteLabel)) sawAdded = true;
      assert.ok(val(e.minuteLabel) >= val(prev.minuteLabel), `seed ${seed}: apito ${e.minuteLabel} abaixo do lance ${prev.minuteLabel}`);
    });
  }
  elements.simOpponentSelect.value = "liverpool.json";
  assert.ok(sawAdded, "alguma semente terminou um tempo nos acréscimos");
});

test("Narração do apito: retomada depois de parada não repete a frase do 2º tempo nem a do início", async () => {
  const sim = await openVascoSubs();
  elements.startSimBtn.onclick();
  await sim.stepMinute();
  // Retomada como depois de expulsão, lesão ou pausa.
  elements.startSimBtn.onclick();
  // A frase entra no buffer do lance e aparece quando ele é revelado.
  const logText = () => sim.getSnapshot().logs.map((e) => e.text).join("\n");
  for (let i = 0; i < 30 && !/Bola rolando de novo/.test(logText()); i++) await sim.stepMinute();
  const log = logText();
  assert.equal((log.match(/Autoriza o árbitro!/g) || []).length, 1, "frase do início só uma vez");
  assert.match(log, /Bola rolando de novo! O jogo recomeça\./);
  assert.doesNotMatch(log, /etapa complementar/, "no 1º tempo não fala do 2º tempo");
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});


test("A3: 0x0 só no trilho; narração com o mais novo em cima, acréscimo do 1º tempo abaixo do intervalo e botão do 2º tempo só no intervalo", async () => {
  const sim = await openLoopSim(424242, { clockMsPerMinute: 2 });
  elements.startSimBtn.onclick?.();
  // Antes do primeiro lance tudo está 0x0: nenhuma barra colorida.
  for (const id of ["statShots", "statCards", "statCorners"]) {
    if (/>0<\/span>[\s\S]*>0<\/span>/.test(elements[id].innerHTML)) {
      assert.match(elements[id].innerHTML, /sim-stat-bar empty"><\/span>/, `${id} 0x0 sem barra verde`);
      assert.doesNotMatch(elements[id].innerHTML, /sim-stat-seg/);
    }
  }
  const htButtonAt = [];
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    const snap = sim.getSnapshot();
    const state = sim.getClockState();
    if (snap.isMatchEnded && state.ended && state.minute >= 90 && state.stoppage >= snap.secondHalfAdded && !state.buffering) break;
    if (elements.startSimBtn.style.display === "block" && /2º Tempo/.test(elements.startSimBtn.innerText)) {
      htButtonAt.push(`${state.minute}${state.buffering ? " (lance ainda na tela)" : ""}`);
      elements.startSimBtn.onclick?.();
    } else if (state.paused) {
      elements.pauseSimBtn.onclick?.();
    }
    await sleepReal(5);
  }
  assert.ok(htButtonAt.length >= 1, "chegou ao intervalo");
  assert.deepEqual([...new Set(htButtonAt)], ["45"], "botão do 2º tempo só com o relógio no intervalo");
  const logs = sim.getSnapshot().logs;
  const ht = logs.findIndex((e) => /Fim do primeiro tempo/.test(e.text));
  assert.ok(ht > 0);
  const before = logs.slice(0, ht).filter((e) => /^(4[6-9]|[5-9]\d)'/.test(e.minuteLabel));
  assert.deepEqual(before.map((e) => `${e.minuteLabel} ${e.text}`), [], "lance do 1º tempo não aparece como 46' antes do intervalo");
  // Mais novo em cima, com minuto, ícone e texto em colunas.
  const feed = elements.simLog._children;
  assert.match(feed[0].innerHTML, /Fim de Papo/, "o último lance fica no topo");
  assert.match(feed[0].innerHTML, /^<span class="log-min">90(\+\d+)?'<\/span><span class="log-icon" aria-hidden="true"><svg[^>]*class="ui-svg-icon"[^>]*>.*<\/svg><\/span><span class="log-text">/);
  assert.match(feed[0].className, /log-special/, "apito final destacado");
  const goal = feed.find((el) => el.dataset.kind === "gol");
  if (goal) assert.match(goal.className, /log-special side-(user|opp)/, "gol destacado com fio na cor do time");
  const common = feed.find((el) => el.dataset.kind === "escanteio");
  if (common) assert.doesNotMatch(common.className, /log-special/, "lance comum em linha simples");
  stopAndRestore(sim);
});

test("A4: fluxo da partida bate com flowForRegisters, mandante em cima, marcas no minuto certo", async () => {
  const { flowForRegisters } = await import("../script/match/visual/flow.js");
  const { snap, registers } = await runBotafogo(424242);
  const before = JSON.stringify(registers);
  const flow = flowForRegisters(registers);
  assert.equal(JSON.stringify(registers), before, "flowForRegisters não altera os registros");
  const svg = elements.simFlow.innerHTML;
  // Área contínua: um ponto por minuto; Vasco mandante sobe a partir do eixo.
  const axisY = Number(svg.match(/class="sim-flow-axis" x1="[\d.]+" y1="([\d.]+)"/)[1]);
  const pts = (cls) => svg.match(new RegExp(`class="sim-flow-area ${cls}" points="([^"]+)"`))[1].split(" ").slice(1, -1).map((p) => Number(p.split(",")[1]));
  const up = pts("up");
  const down = pts("down");
  assert.equal(up.length, 90, "um ponto por minuto");
  assert.equal(down.length, 90);
  const value = new Map(flow.minutes.map((e) => [e.minute, e.value]));
  for (let m = 1; m <= 90; m++) {
    const v = value.get(m) || 0;
    const strong = Math.abs(v) >= 0.05; // abaixo disso, fica no eixo
    assert.equal(up[m - 1] < axisY - 0.01, strong && v > 0, `minuto ${m}: mandante para cima`);
    assert.equal(down[m - 1] > axisY + 0.01, strong && v < 0, `minuto ${m}: visitante para baixo`);
  }
  assert.match(svg, /class="sim-flow-ht"/, "linha tracejada do intervalo");
  assert.match(svg, />Intervalo<\/text>/, "rótulo do intervalo");
  // Gols, cartões e trocas no minuto do evento.
  const marks = (cls) => [...svg.matchAll(new RegExp(`class="sim-flow-mark sim-flow-${cls}" data-minute="(\\d+)" data-side="(user|opp)"`, "g"))].map((m) => `${m[1]}:${m[2]}`);
  // Gols e cartões vêm das listas do placar (o último lance de cada tempo é gravado
  // sem eventos nos registros); onde o fluxo também marca, o minuto bate.
  assert.equal(marks("gol").length, snap.homeScore + snap.awayScore, "uma bolinha por gol, inclusive no último lance do tempo");
  for (const g of flow.icons.filter((i) => i.type === "gol")) assert.ok(marks("gol").includes(`${g.minute}:${g.side}`), `gol ${g.minute}' no minuto do registro`);
  const scorerText = elements.simHomeScorers.innerHTML + elements.simAwayScorers.innerHTML;
  for (const key of marks("gol")) assert.match(scorerText, new RegExp(`>[^<]+ (?:[^<]*, )?${key.split(":")[0]}(?:\\+\\d+)?'`), `gol ${key} com o mesmo minuto do placar`);
  const cardCount = snap.homeCards.filter((c) => c.type !== "red").length + snap.awayCards.filter((c) => c.type !== "red").length;
  assert.equal(marks("amarelo").length, cardCount, "um retângulo por amarelo");
  for (const c of flow.icons.filter((i) => i.type === "amarelo")) assert.ok(marks("amarelo").includes(`${c.minute}:${c.side}`));
  const subs = snap.substitutions.map((sub) => `${sub.minute}:${sub.side === "home" ? "user" : "opp"}`);
  assert.deepEqual(marks("sub"), subs, "seta dupla de cada substituição, no minuto dela");
  assert.ok(subs.length >= 1, "o adversário troca nesta semente");
});

// Playtest Vasco x Mirassol: troca feita durante a contagem tira de campo um
// jogador que o lance já calculado (à frente do relógio) vai expulsar.
async function findUserRedLance() {
  // Semente 73: vermelho direto no goleiro no lance 41-44 (achada varrendo 1..600, rival sem estilo).
  for (const seed of [73]) {
    const { snap, registers } = await runBotafogo(seed, { rivalTactics: false });
    const red = snap.homeCards.find((c) => c.type === "red");
    if (!red) continue;
    const log = snap.logs.find((e) => e.type === "log-card-red" && e.text.includes(red.name));
    const lance = log && registers.find((r) => r.to === log.minute);
    // Fora do último lance de cada tempo (cortes param o relógio no apito).
    if (!lance || lance.to === 45 || lance.to === 90 || lance.to - lance.from < 2) continue;
    return { seed, name: red.name, lance };
  }
  return null;
}

test("Troca na contagem: jogador substituído não é expulso pelo lance já calculado nem deixa o time com um a menos", async () => {
  const found = await findUserRedLance();
  assert.ok(found, "nenhuma semente com vermelho do usuário fora de corte");
  const { seed, name, lance } = found;
  const sim = await openLoopSim(seed, { clockMsPerMinute: 40, rivalTactics: false });
  elements.startSimBtn.onclick?.();
  let subbedAt = null;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const snap = sim.getSnapshot();
    const state = sim.getClockState();
    if (subbedAt === null && snap.minute === lance.to && state.buffering && state.minute < lance.to) {
      const out = elements.subOutList.innerHTML.match(new RegExp(`data-idx="(\\d+)"[^>]*title="${name}[^"]*"`));
      const inIdx = benchIdxOf(name.startsWith("GK") ? "GK Reserva" : "MC Reserva");
      assert.ok(out, `${name} não está na lista de titulares`);
      tap(elements.subInList, inIdx);
      tap(elements.subOutList, Number(out[1]));
      assert.equal(elements.confirmSubBtn.disabled, false);
      subbedAt = state.minute;
      elements.confirmSubBtn.onclick();
    }
    if (subbedAt !== null && !state.buffering && state.minute >= lance.to) break;
    if (snap.isHalfTime && !state.ended && elements.startSimBtn.style.display === "block" && /2º Tempo/.test(elements.startSimBtn.innerText)) elements.startSimBtn.onclick?.();
    else if (state.paused && subbedAt === null) elements.pauseSimBtn.onclick?.();
    await sleepReal(3);
  }
  await sleepReal(50);
  const snap = sim.getSnapshot();
  const subOut = elements.subOutList.innerHTML;
  stopAndRestore(sim);
  assert.ok(subbedAt !== null, `não achou a janela do lance ${lance.from}-${lance.to} (semente ${seed})`);
  const sub = snap.substitutions.find((s) => s.side === "home");
  assert.equal(sub?.outName, name, "troca registrada");
  const after = snap.logs.filter((e) => e.minute >= subbedAt).map((e) => e.text).join("\n");
  assert.ok(!snap.homeCards.some((c) => c.type === "red" && c.name === name), `${name} saiu aos ${subbedAt}' e levou vermelho no lance ${lance.from}-${lance.to}\n${after}`);
  assert.doesNotMatch(after, /um a menos/, "narração de um a menos com 11 em campo");
  assert.doesNotMatch(subOut, /expuls/i, "lista de titulares mostra expulso");
});

test("Troca na contagem: gol do lance já sorteado continua, mas é de quem entrou, não de quem saiu", async () => {
  let found = null;
  // Sementes achadas varrendo: gol do Vasco num lance com contagem (fora do apito).
  for (const seed of [8, 6, 2]) {
    const { snap, registers } = await runBotafogo(seed);
    for (const e of snap.logs) {
      if (e.type !== "log-goal") continue;
      const name = snap.homeScorers.find((n) => e.text.includes(n) && !/GK/.test(n));
      const lance = name && registers.find((r) => r.to === e.minute);
      if (!lance || lance.to === 45 || lance.to === 90 || lance.to - lance.from < 2) continue;
      found = { seed, name, lance };
      break;
    }
    if (found) break;
  }
  assert.ok(found, "nenhuma semente com gol do usuário fora de corte");
  const { seed, name, lance } = found;
  const sim = await openLoopSim(seed, { clockMsPerMinute: 40 });
  elements.startSimBtn.onclick?.();
  let subbedAt = null;
  let inName = null;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const snap = sim.getSnapshot();
    const state = sim.getClockState();
    if (subbedAt === null && snap.minute === lance.to && state.buffering && state.minute < lance.to) {
      const out = elements.subOutList.innerHTML.match(new RegExp(`data-idx="(\\d+)"[^>]*title="${name}[^"]*"`));
      inName = "MC Reserva";
      tap(elements.subInList, benchIdxOf(inName));
      tap(elements.subOutList, Number(out[1]));
      assert.equal(elements.confirmSubBtn.disabled, false);
      subbedAt = state.minute;
      elements.confirmSubBtn.onclick();
    }
    if (subbedAt !== null && !state.buffering && state.minute >= lance.to) break;
    if (snap.isHalfTime && !state.ended && elements.startSimBtn.style.display === "block" && /2º Tempo/.test(elements.startSimBtn.innerText)) elements.startSimBtn.onclick?.();
    else if (state.paused) elements.pauseSimBtn.onclick?.();
    await sleepReal(3);
  }
  await sleepReal(50);
  const snap = sim.getSnapshot();
  stopAndRestore(sim);
  assert.ok(subbedAt !== null, `não achou a janela do lance ${lance.from}-${lance.to} (semente ${seed})`);
  const after = snap.logs.filter((e) => e.minute >= subbedAt && !/^🔄 Sai/.test(e.text));
  assert.ok(!after.some((e) => e.text.includes(name)), `${name} saiu aos ${subbedAt}' e ainda aparece na jogada`);
  assert.ok(!snap.homeScorers.includes(name), `${name} saiu e ficou com o gol`);
  assert.ok(snap.homeScorers.includes(inName), `gol do lance ${lance.from}-${lance.to} passa para ${inName}`);
  assert.ok(after.some((e) => e.type === "log-goal" && e.text.includes(inName)), "narração do gol com quem entrou");
});

test("Troca na contagem: quem saiu não se machuca no lance já sorteado", async () => {
  let found = null;
  // Semente achada varrendo: lesão do Vasco num lance com contagem (fora do apito).
  for (let seed = 1; seed <= 60; seed++) {
    const { snap, registers } = await runBotafogo(seed);
    for (const e of snap.logs) {
      if (e.type !== "log-injury") continue;
      const name = snap.homeInjuries.map((x) => x.name).find((n) => e.text.includes(n));
      const lance = name && registers.find((r) => r.to === e.minute);
      if (!lance || lance.to === 45 || lance.to === 90 || lance.to - lance.from < 2) continue;
      found = { seed, name, lance };
      break;
    }
    if (found) break;
  }
  assert.ok(found, "nenhuma semente com lesão do usuário fora de corte");
  const { seed, name, lance } = found;
  const sim = await openLoopSim(seed, { clockMsPerMinute: 40 });
  elements.startSimBtn.onclick?.();
  let subbedAt = null;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const snap = sim.getSnapshot();
    const state = sim.getClockState();
    if (subbedAt === null && snap.minute === lance.to && state.buffering && state.minute < lance.to) {
      const out = elements.subOutList.innerHTML.match(new RegExp(`data-idx="(\\d+)"[^>]*title="${name}[^"]*"`));
      tap(elements.subInList, benchIdxOf("MC Reserva"));
      tap(elements.subOutList, Number(out[1]));
      assert.equal(elements.confirmSubBtn.disabled, false);
      subbedAt = state.minute;
      elements.confirmSubBtn.onclick();
    }
    if (subbedAt !== null && !state.buffering && state.minute >= lance.to) break;
    if (snap.isHalfTime && !state.ended && elements.startSimBtn.style.display === "block" && /2º Tempo/.test(elements.startSimBtn.innerText)) elements.startSimBtn.onclick?.();
    else if (state.paused) elements.pauseSimBtn.onclick?.();
    await sleepReal(3);
  }
  await sleepReal(50);
  const snap = sim.getSnapshot();
  stopAndRestore(sim);
  assert.ok(subbedAt !== null, `não achou a janela do lance ${lance.from}-${lance.to} (semente ${seed})`);
  const after = snap.logs.filter((e) => e.minute >= subbedAt && !/^🔄 Sai/.test(e.text));
  assert.ok(!after.some((e) => e.text.includes(name)), `${name} saiu aos ${subbedAt}' e ainda aparece no lance`);
  assert.ok(!snap.homeInjuries.some((x) => x.name === name), `${name} saiu e ficou lesionado`);
});

test("Substituição da IA não acontece após os 90 minutos (nem nos acréscimos do apito final)", async () => {
  for (const seed of [424242, 1, 2, 7, 13, 42, 99, 1001, 2025, 77777]) {
    const { snap } = await runBotafogo(seed);
    for (const s of snap.substitutions || []) {
      assert.ok(s.minute < 90, `seed ${seed}: substituição de ${s.side} (${s.outName}->${s.inName}) ocorreu em ${s.minute}'`);
    }
    const lateSubLogs = snap.logs.filter((e) => /SUBSTITUIÇÃO NO ADVERSÁRIO/.test(e.text) && e.minute >= 90);
    assert.equal(lateSubLogs.length, 0, `seed ${seed}: log de substituição da IA aos 90+`);
  }
});

test("Narração respeita concordância singular/plural (sem '1 desarmes', '1 faltas', etc.)", async () => {
  const badRe = /(^|\D)1 (desarmes|passes|faltas|finalizações|cruzamentos|impedimentos)\b/;
  for (const seed of [424242, 1, 2, 3, 4, 5, 7, 13, 42, 99, 1001, 2025, 77777]) {
    const { snap } = await runBotafogo(seed);
    for (const e of snap.logs) {
      assert.doesNotMatch(e.text, badRe, `seed ${seed}: erro de concordância em "${e.text}"`);
    }
  }
});

test("Alerta de exaustão não dispara nos primeiros 30 minutos com titulares descansados", async () => {
  for (const seed of [424242, 1, 2, 3, 4, 5, 7, 13, 42, 99, 1001, 2025, 77777]) {
    const { snap } = await runBotafogo(seed);
    const earlyExhaust = snap.logs.filter((e) => /parece exausto/.test(e.text) && e.minute < 35);
    assert.equal(earlyExhaust.length, 0, `seed ${seed}: exaustão precoce ${JSON.stringify(earlyExhaust)}`);
  }
});

test("Faltas e escanteios em volume realista e determinístico (sem mexer no RNG principal)", async () => {
  const seeds = [424242, 1001, 2025, 77777, 98765, 1, 2, 3, 4, 5];
  let totalFouls = 0;
  let totalCorners = 0;
  for (const seed of seeds) {
    const { snap } = await runBotafogo(seed);
    totalFouls += (snap.stats.homeFouls || 0) + (snap.stats.awayFouls || 0);
    totalCorners += (snap.stats.homeCorners || 0) + (snap.stats.awayCorners || 0);
  }
  const avgFouls = totalFouls / seeds.length;
  const avgCorners = totalCorners / seeds.length;
  assert.ok(avgFouls >= 8 && avgFouls <= 30, `média de faltas fora da faixa: ${avgFouls.toFixed(1)}`);
  assert.ok(avgCorners >= 5 && avgCorners <= 18, `média de escanteios fora da faixa: ${avgCorners.toFixed(1)}`);
  const runA = await runBotafogo(424242);
  const runB = await runBotafogo(424242);
  assert.equal(runA.snap.stats.homeFouls, runB.snap.stats.homeFouls);
  assert.equal(runA.snap.stats.awayFouls, runB.snap.stats.awayFouls);
  assert.equal(runA.snap.stats.homeCorners, runB.snap.stats.homeCorners);
  assert.equal(runA.snap.stats.awayCorners, runB.snap.stats.awayCorners);
});

test("Banco (regressão pointer capture): toque seleciona sem capturar ponteiro, troca titulares e passa braçadeira", async () => {
  const sim = await openVascoSubs();
  let captured = 0;
  let released = 0;
  elements.simMiniPitch.setPointerCapture = () => { captured++; };
  elements.simMiniPitch.releasePointerCapture = () => { released++; };
  try {
    const target = (idx) => ({ closest: () => ({ dataset: { idx: String(idx) }, classList: { contains: () => false } }) });
    // Toque sem arrastar (< 6px): NÃO pode capturar ponteiro.
    elements.simMiniPitch.onpointerdown({ target: target(10), clientX: 10, clientY: 10, pointerId: 7 });
    elements.simMiniPitch.onpointerup({ target: target(10), clientX: 11, clientY: 11, pointerId: 7 });
    elements.simMiniPitch.onclick({ target: target(10) });
    assert.equal(captured, 0, "toque simples não pode chamar setPointerCapture");
    assert.match(elements.simMiniPitch.innerHTML, /class="sub-list-item sim-mini-node selected"[^>]*data-idx="10"/);
    assert.match(elements.simSubPreview.innerHTML, /data-make-captain="1"/);

    // Clicar em filho dentro do botão "Passar a braçadeira" também transfere a braçadeira.
    elements.simSubPreview.onclick({
      target: {
        dataset: {},
        closest: (sel) => (sel === "[data-make-captain]" ? { dataset: { makeCaptain: "1" } } : null),
      },
    });
    assert.match(elements.simMiniPitch.innerHTML, /data-idx="10"[\s\S]*?sim-mini-cap" title="Capitão">C<\/span>/);

    // Troca de posição entre dois titulares (10 ↔ 8).
    const nameAt = (i) => elements.simMiniPitch.innerHTML.match(new RegExp(`data-idx="${i}"[^>]*title="([^"]+)"`))?.[1]?.split(" · ")[0];
    const [n10, n8] = [nameAt(10), nameAt(8)];
    tap(elements.simMiniPitch, 10);
    tap(elements.simMiniPitch, 8);
    assert.equal(elements.confirmSubBtn.innerText, "Confirmar troca de posição");
    assert.equal(elements.confirmSubBtn.disabled, false);
    elements.confirmSubBtn.onclick();
    assert.equal(nameAt(10), n8);
    assert.equal(nameAt(8), n10);

    // Arraste real (>= 6px): captura e solta ponteiro.
    elements.simMiniPitch.onpointerdown({ target: target(1), clientX: 0, clientY: 0, pointerId: 9 });
    elements.simMiniPitch.onpointermove({ clientX: 40, clientY: 20 });
    elements.simMiniPitch.onpointerup({ clientX: 40, clientY: 20 });
    assert.equal(captured, 1, "arraste real chama setPointerCapture");
    assert.equal(released, 1, "fim do arraste chama releasePointerCapture");
  } finally {
    delete elements.simMiniPitch.setPointerCapture;
    delete elements.simMiniPitch.releasePointerCapture;
    sim.stop();
    elements.simOpponentSelect.value = "liverpool.json";
  }
});

test("Narração e Banco renderizados usam ícones SVG (sem emojis pictográficos no DOM)", async () => {
  await runBotafogo(424242);
  const emojiRe = /\p{Extended_Pictographic}/u;
  for (const el of elements.simLog._children) {
    assert.doesNotMatch(el.innerHTML || "", emojiRe, `emoji no log renderizado: ${el.innerHTML}`);
  }
  assert.doesNotMatch(elements.simMiniPitch.innerHTML || "", emojiRe, "emoji no mini-campo");
  assert.doesNotMatch(elements.subOutList.innerHTML || "", emojiRe, "emoji na lista de titulares");
  assert.doesNotMatch(elements.simTimeline.innerHTML || "", emojiRe, "emoji na linha do tempo");
});

test("Acréscimos reais: placa nos dois tempos, relógio percorre 45+X e 90+X e botão Finalizar só aparece no fim", async () => {
  const sim = await openLoopSim(424242, { clockMsPerMinute: 2 });
  elements.startSimBtn.onclick?.();
  const seenClocks = new Set();
  let prematureFinalize = null;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    const snap = sim.getSnapshot();
    const state = sim.getClockState();
    seenClocks.add(elements.simTime.innerText);
    const finalizeVisible =
      elements.startSimBtn.style.display === "block" &&
      elements.startSimBtn.innerText === "Finalizar e Salvar Resultados";
    const trulyEnded =
      snap.isMatchEnded &&
      state.ended &&
      state.minute >= 90 &&
      state.stoppage >= snap.secondHalfAdded &&
      !state.buffering;
    if (finalizeVisible && !trulyEnded) {
      prematureFinalize = { clock: elements.simTime.innerText, state, ended: snap.isMatchEnded };
      break;
    }
    if (trulyEnded) break;
    if (
      snap.isHalfTime &&
      !state.ended &&
      elements.startSimBtn.style.display === "block" &&
      /2º Tempo/.test(elements.startSimBtn.innerText)
    ) {
      elements.startSimBtn.onclick?.();
    } else if (state.paused) {
      elements.pauseSimBtn.onclick?.();
    }
    await sleepReal(5);
  }
  const snap = sim.getSnapshot();
  stopAndRestore(sim);

  assert.equal(prematureFinalize, null, `Finalizar apareceu cedo: ${JSON.stringify(prematureFinalize)}`);
  assert.ok(snap.firstHalfAdded >= 2 && snap.firstHalfAdded <= 4, `acréscimo 1T=${snap.firstHalfAdded}`);
  assert.ok(snap.secondHalfAdded >= 3 && snap.secondHalfAdded <= 6, `acréscimo 2T=${snap.secondHalfAdded}`);
  const logs = snap.logs.map((l) => l.text).join("\n");
  assert.match(logs, /\+\d+ minutos de acréscimo no 1º tempo/);
  assert.match(logs, /\+\d+ minutos de acréscimo no 2º tempo/);
  assert.ok([...seenClocks].some((t) => /45\+\d+'/.test(t)), `não exibiu 45+X': ${[...seenClocks].join(" | ")}`);
  assert.ok([...seenClocks].some((t) => /90\+\d+'/.test(t)), `não exibiu 90+X': ${[...seenClocks].join(" | ")}`);
  assert.ok([...seenClocks].some((t) => /Encerrado · 90\+\d+'/.test(t)), "não exibiu Encerrado · 90+X'");
});

test("Assistências: nunca em falta/rebote, aparecem na narração quando existem e nem todo gol tem", async () => {
  let sawWithAssist = false;
  let sawWithoutAssist = false;
  let sawFoulOrRebound = false;
  for (const seed of [424242, 1, 2, 3, 4, 5, 7, 13, 42, 99, 2024, 77777]) {
    const { snap } = await runBotafogo(seed);
    const goalLogs = snap.logs.filter((l) => /GOOOOO/.test(l.text));
    for (const l of goalLogs) {
      if (/cobrança de falta|rebote/i.test(l.text)) {
        sawFoulOrRebound = true;
        assert.doesNotMatch(l.text, /Assistência de|assistência de/i, `falta/rebote com assistente: ${l.text}`);
      }
      if (/Assistência de |assistência de |cobra o escanteio na medida|escanteio de /i.test(l.text)) {
        sawWithAssist = true;
      } else {
        sawWithoutAssist = true;
      }
    }
    const totalGoals = snap.homeScore + snap.awayScore;
    const totalAssists = snap.homeAssists.length + snap.awayAssists.length;
    assert.ok(totalAssists <= totalGoals, `seed ${seed}: mais assistências (${totalAssists}) que gols (${totalGoals})`);
  }
  assert.ok(sawWithAssist, "algum gol teve assistente narrado");
  assert.ok(sawWithoutAssist, "algum gol ocorreu sem assistente");
  assert.ok(sawFoulOrRebound, "alguma semente gerou gol de falta ou rebote para validar");
});

test("IA adversária faz substituições táticas/por desgaste (todas antes dos 90')", async () => {
  const counts = [];
  for (const seed of [424242, 1, 7, 13, 99]) {
    const { snap } = await runBotafogo(seed);
    const away = (snap.substitutions || []).filter((s) => s.side === "away");
    counts.push(away.length);
    assert.ok(away.length >= 2, `seed ${seed}: adversário fez poucas trocas (${away.length})`);
    for (const s of away) {
      assert.ok(s.minute >= 55 && s.minute < 90, `seed ${seed}: troca rival fora da janela (${s.minute}')`);
    }
  }
  assert.ok(counts.every((n) => n >= 2), `trocas rivais por semente: ${counts.join(",")}`);
});

test("Nota congelada: titular substituído mantém exatamente a mesma nota até o apito final", async () => {
  const sim = await openVascoSubs();
  elements.startSimBtn.onclick?.();
  let guard = 0;
  while (sim.getSnapshot().minute < 30 && guard++ < 25) await sim.stepMinute();
  const outName = elements.simMiniPitch.innerHTML.match(/data-idx="8"[^>]*title="([^"]+)"/)?.[1]?.split(" · ")[0];
  const noteAtSub = sim.getSnapshot().homeRatings[outName];
  assert.ok(Number.isFinite(noteAtSub), `nota antes de sair inválida para ${outName}`);
  elements.simMiniPitch.onclick?.({ target: { closest: (sel) => (sel === ".sub-list-item" ? { dataset: { idx: "8" }, classList: { contains: () => false } } : null) } });
  const benchBtn = { dataset: { idx: "0" }, classList: { contains: () => false } };
  elements.subInList.onclick?.({ target: { closest: (sel) => (sel === ".sub-list-item" ? benchBtn : null) } });
  assert.equal(elements.confirmSubBtn.disabled, false);
  elements.confirmSubBtn.onclick?.();
  assert.ok(sim.getSnapshot().substitutions.some((s) => s.side === "home" && s.outName === outName), "substituição aplicada");

  while (!sim.getSnapshot().isMatchEnded && guard++ < 120) {
    if (sim.getSnapshot().isHalfTime && elements.startSimBtn.style.display === "block" && /2º Tempo/.test(elements.startSimBtn.innerText)) {
      elements.startSimBtn.onclick?.();
    }
    await sim.stepMinute();
  }
  const finalNote = sim.getSnapshot().homeRatings[outName];
  assert.equal(finalNote, noteAtSub, `nota de ${outName} mudou após sair (${noteAtSub} -> ${finalNote})`);
  sim.stop();
  elements.simOpponentSelect.value = "liverpool.json";
});
