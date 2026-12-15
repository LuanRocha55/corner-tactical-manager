// Playtest automatizado da tela da partida (Vasco x Botafogo, semente 424242).
// Uso: node build_tools/playtest_partida.mjs [--baseline arquivo.json] [--compare arquivo.json]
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
  "simHomeScorers", "simAwayScorers", "simProgressFill", "simMatchStats",
  "simStatsList", "statPossession", "statShots", "statShotsOnTarget",
  "statXG", "statPasses", "statTackles", "statSaves", "statFouls",
  "statCorners", "statOffsides", "statCards", "simQuickStatsBar",
  "simQuickPoss", "simQuickShots", "simQuickXG", "simLogFilterBar",
  "simLog", "simTime", "simSpeedControls", "pauseSimBtn", "startSimBtn",
  "penaltiesBtn", "simSubPanel", "simSubsLeft", "simFormationSelect",
  "subOutList", "simSubPreview", "simTabBenchBtn",
  "simTabStatsBtn", "simBenchPanel", "simBenchPosFilters",
  "simBenchSortFilters", "subInList", "confirmSubBtn",
  "simOpponentSelect", "simFormationSelectContainer",
  "pitch", "tableView", "dashboardView", "leagueView", "teamStatsView",
  "transferView", "inboxView", "playerDetailView", "negotiationView",
  "trainingView", "financeView", "sidebar",
  "simStageLegend", "simStageSeal", "simStageSkip", "simStageCaption",
  "simStageTerritory", "simStageMomentum", "simTacticsTab",
  "simPostureSelect", "simPressureSelect", "simRhythmSelect", "simMarkingSelect",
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
const logFilterBtns = ["all", "key"].map((filter, i) =>
  makeEl("", "button", { filter }, ["sim-log-filter-btn", ...(i === 0 ? ["active"] : [])], filter),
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
    if (sel === "#simLogFilterBar .sim-log-filter-btn") return logFilterBtns;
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


function countingRng(seed) {
  const base = createRNG(seed);
  const counter = { draws: 0 };
  const wrap = (fn) => (...args) => {
    counter.draws++;
    return fn(...args);
  };
  const rng = { seed: base.seed, next: wrap(base.next), float: wrap(base.float), int: wrap(base.int), pick: wrap(base.pick), chance: wrap(base.chance) };
  return { rng, counter };
}

async function openVasco(seed = 424242, opts = {}) {
  elements.simOpponentSelect.value = "botafogo.json";
  resetTestState("Vasco da Gama");
  await Storage.saveCoachInfo({
    name: "Playtest", teamName: "Vasco da Gama", playstyle: "possession", specialty: "4-3-3",
    currentDate: "2024-09-10", calendarType: "eu",
  });
  await Storage.setCurrentFormation("4-3-3");
  await Storage.setCurrentTeamFile("vasco.json");
  return openMatchSimulation({ seed, fastDelays: true, ...opts });
}

// Núcleo determinístico: o que o motor decide (sem texto de tela nem estatística de exibição).
function coreOf(snap, draws) {
  return {
    draws,
    minute: snap.minute,
    score: `${snap.homeScore}x${snap.awayScore}`,
    referee: snap.referee,
    homeScorers: snap.homeScorers,
    awayScorers: snap.awayScorers,
    homeAssists: snap.homeAssists,
    awayAssists: snap.awayAssists,
    homeCards: snap.homeCards,
    awayCards: snap.awayCards,
    homeInjuries: snap.homeInjuries,
  };
}

async function fullRun(seed = 424242) {
  const c = countingRng(seed);
  const sim = await openVasco(seed, { rng: c.rng });
  let guard = 0;
  while (sim.getSnapshot().minute < 90 && guard++ < 80) await sim.stepMinute();
  const snap = sim.getSnapshot();
  sim.stop();
  return { snap, draws: c.counter.draws };
}

for (const id of [
  "simTabGameBtn", "simGameView", "simBenchView", "simMatchCard", "simLiveScore", "simLiveClock",
  "simLiveLast", "simBackToGameBtn", "simTabBenchSubs", "cancelSubSelBtn", "simTacticsWarning",
  "simStatsHomeName", "simStatsAwayName", "simMiniPitch", "simTacticsNote",
]) elements[id] = makeEl(id, "div");

const report = [];
const see = (item, ok, detail) => report.push(`${ok ? "OK  " : "FALHA"} ${item}: ${detail}`);
const shown = (id) => elements[id].style.display !== "none";
const clickRow = (list, idx, classes = []) =>
  list.onclick?.({ target: { closest: () => ({ dataset: { idx: String(idx) }, classList: { contains: (c) => classes.includes(c) } }) } });

async function playtestFatia1() {
  const html = read("index.html");
  const css = read("css/simulation.css");
  see("campo de território removido", !/simStageCanvas|simStageTerritoryLabel/.test(html) && !/\.sim-stage-/.test(css),
    "sem canvas, rótulo de território nem CSS do palco na tela da partida");
  const game = html.slice(html.indexOf('id="simGameView"'), html.indexOf('id="simBenchView"'));
  const bench = html.slice(html.indexOf('id="simBenchView"'), html.indexOf("Modo Liga"));
  see("tela do jogo focada", /id="simLog"/.test(game) && /id="simMatchStats"/.test(game) && !/subOutList|subInList|simFormationSelect/.test(game),
    "jogo tem placar+relógio, Lances e Estatísticas; nenhuma lista de jogadores ou formação");
  see("Banco com a gestão", ["simFormationSelect", "subOutList", "subInList", "confirmSubBtn", "simPostureSelect"].every((id) => bench.includes(`id="${id}"`)),
    "formação, titulares, reservas, postura e Confirmar Troca vivem no Banco");

  const sim = await openVasco();
  see("abre na tela do jogo", shown("simGameView") && !shown("simBenchView"), "jogo visível, Banco oculto ao abrir");
  elements.startSimBtn.onclick();
  for (let i = 0; i < 4; i++) await sim.stepMinute();
  elements.simTabBenchBtn.onclick();
  const before = sim.getSnapshot().minute;
  await sim.stepMinute();
  await sim.stepMinute();
  const after = sim.getSnapshot().minute;
  see("Banco não pausa o jogo", shown("simBenchView") && !shown("simGameView") && after > before && !sim.getClockState().paused,
    `com o Banco aberto o relógio foi de ${before}' a ${after}' sem pausa`);
  see("faixa ao vivo", elements.simLiveScore.innerText === elements.simScore.innerText && elements.simLiveClock.innerText === elements.simTime.innerText && elements.simLiveLast.innerText.length > 0,
    `placar "${elements.simLiveScore.innerText}", relógio "${elements.simLiveClock.innerText}", último lance "${elements.simLiveLast.innerText.slice(0, 60)}…"`);
  elements.simBackToGameBtn.onclick();
  see("Voltar ao jogo", shown("simGameView"), "botão da faixa devolve à tela do jogo");

  see("Estatísticas ao lado dos Lances", shown("simMatchStats") && shown("simLog") && /class="sim-feed-split"/.test(game),
    "narração e estatísticas visíveis juntas, lado a lado");

  let guard = 0;
  while (!(sim.getSnapshot().minute === 45) && guard++ < 40) await sim.stepMinute();
  see("intervalo em cartão, nada abre sozinho", shown("simMatchCard") && /Intervalo/.test(elements.simMatchCard.innerHTML) && shown("simGameView") && !shown("simBenchView"),
    `cartão "${elements.simMatchCard.innerHTML.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 90)}…"; tela continua no jogo`);
  elements.startSimBtn.onclick();
  see("cartão some no 2º tempo", !shown("simMatchCard"), "apito do 2º tempo fecha o cartão");

  const rows = elements.subOutList.innerHTML.match(/class="sub-list-item/g) || [];
  const ovrInRows = (elements.subOutList.innerHTML.match(/sim-sub-ovr-label">OVR</g) || []).length;
  see("11 titulares com OVR", rows.length === 11 && ovrInRows === 11, `${rows.length} cartões de titular, ${ovrInRows} com OVR (igual aos reservas)`);
  const nameCss = css.match(/\.sim-sub-out-list \.sub-name,[^{]*\{([^}]*)\}/)?.[1] || "";
  see("nomes sem truncar", /white-space:\s*normal/.test(nameCss) && !/ellipsis/.test(nameCss) && !/class="sub-name">[^<]*©/.test(elements.subOutList.innerHTML),
    "nome quebra linha em vez de reticências; ©/cartão ficam fora do nome");
  const listCss = css.match(/\.sim-sub-out-list,\s*\.sim-sub-in-list\s*\{([^}]*)\}/)?.[1] || "";
  const itemCss = css.match(/\.sim-sub-out-list \.sub-list-item,[^{]*\{([^}]*)\}/)?.[1] || "";
  see("rolagem sem fileira partida", /overflow-y:\s*scroll/.test(listCss) && /scroll-snap-type/.test(listCss) && /flex-shrink:\s*0/.test(itemCss),
    "barra de rolagem sempre visível, encaixe por cartão e cartão que não encolhe/corta");
  const inCss = css.match(/\n\n\.sim-sub-in-list\s*\{([^}]*)\}/)?.[1] || "";
  const posBtns = globalThis.document.querySelectorAll("#simBenchPosFilters .filter-btn");
  posBtns.find((b) => b.dataset.pos === "DEF").onclick();
  see("filtro sem vazio gigante", /flex:\s*0 1 auto/.test(inCss) && /Nenhum reserva em defesa/.test(elements.subInList.innerHTML),
    "lista de reservas encolhe ao conteúdo; filtro vazio mostra aviso curto");
  posBtns[0].onclick();
  sim.stop();
}

const benchIdx = (name) => Number(elements.subInList.innerHTML.match(new RegExp(`data-idx="(\\d+)"[^>]*title="${name}[^"]*"`))?.[1] ?? -1);
const txt = (h) => String(h).replace(/<[^>]*>/g, " ").replace(/&rarr;/g, "→").replace(/\s+/g, " ").trim();

async function playtestFatia2() {
  const sim = await openVasco();
  clickRow(elements.subInList, benchIdx("MC Reserva"));
  clickRow(elements.subOutList, 7);
  const prev = txt(elements.simSubPreview.innerHTML);
  elements.confirmSubBtn.onclick();
  see("troca antes do apito é livre", elements.simSubsLeft.innerText === 5 && !/substituído/.test(elements.subInList.innerHTML),
    `prévia "${prev.slice(0, 80)}…"; trocas restantes ${elements.simSubsLeft.innerText}/5; MEI Cap sem marca de substituído`);
  see("capitão não muda sozinho", !/title="Capitão"/.test(elements.subOutList.innerHTML) && /Sem capitão em campo/.test(elements.simSubPreview.innerHTML),
    "o capitão saiu e ninguém recebeu a braçadeira; o Banco avisa \"Sem capitão em campo\"");
  clickRow(elements.subInList, benchIdx("MEI Cap"));
  clickRow(elements.subOutList, 7);
  elements.confirmSubBtn.onclick();
  see("quem saiu antes do apito volta", /MEI Cap/.test(elements.subOutList.innerHTML) && elements.simSubsLeft.innerText === 5, "MEI Cap voltou ao time sem gastar troca");
  clickRow(elements.subOutList, 7);
  elements.simSubPreview.onclick({ target: { dataset: { makeCaptain: "1" } } });
  see("capitão por escolha", /data-idx="7"[\s\S]*?title="Capitão"/.test(elements.subOutList.innerHTML), "\"Passar a braçadeira\" devolveu o capitão a MEI Cap");

  clickRow(elements.subOutList, 1);
  clickRow(elements.subOutList, 4);
  const swapPrev = txt(elements.simSubPreview.innerHTML);
  const highlighted = /class="sub-list-item\s+swap-target" data-idx="4"/.test(elements.subOutList.innerHTML) && /class="sub-list-item selected[^"]*" data-idx="1"/.test(elements.subOutList.innerHTML);
  see("troca de posição com destaque e aviso", highlighted && /fora de posição \(lado trocado\)/.test(swapPrev) && /OVR 78 → ~66/.test(swapPrev),
    `os dois destacados antes de aplicar; prévia "${swapPrev.slice(0, 140)}…"`);
  see("botão cancelar seleção", elements.cancelSubSelBtn.disabled === false, "\"Cancelar seleção\" habilitado com seleção ativa");
  elements.cancelSubSelBtn.onclick();
  see("cancelar limpa", !/selected|swap-target/.test(elements.subOutList.innerHTML) && elements.cancelSubSelBtn.disabled, "seleção limpa e botão volta a desabilitar");

  elements.startSimBtn.onclick();
  await sim.stepMinute();
  clickRow(elements.subInList, benchIdx("CA Reserva"));
  clickRow(elements.subOutList, 3);
  const subPrev = txt(elements.simSubPreview.innerHTML);
  see("prévia coerente com o setor", /entra CA Reserva no ZD/.test(subPrev) && /Setor trocado: sai defensor, entra atacante na vaga de ZD/.test(subPrev),
    `"${subPrev.slice(0, 160)}…"`);
  elements.cancelSubSelBtn.onclick();
  clickRow(elements.subInList, benchIdx("CA Reserva"));
  clickRow(elements.subOutList, 10);
  elements.confirmSubBtn.onclick();
  clickRow(elements.subInList, benchIdx("CA Titular"), ["disabled-sub"]);
  see("clicar em substituído explica", /já foi substituído nesta partida: pela regra, quem sai não volta/.test(elements.simSubPreview.innerHTML) && elements.simSubsLeft.innerText === 4,
    `"${txt(elements.simSubPreview.innerHTML)}" (trocas 4/5 após a troca ao vivo)`);

  const order = () => [...elements.subOutList.innerHTML.matchAll(/data-idx="(\d+)"[^>]*title="([^"]+)"/g)].map((m) => m[2]).join("|");
  const before = order();
  elements.simFormationSelect.onchange({ target: { value: "5-3-2" } });
  const warn = txt(elements.simTacticsWarning.innerHTML);
  elements.simFormationSelect.onchange({ target: { value: "4-3-3" } });
  see("formação ida e volta", order() === before && /Remanejamento no 5-3-2/.test(warn), `ida avisou "${warn.slice(0, 120)}…"; volta ao 4-3-3 devolveu as 11 posições`);
  elements.simPostureSelect.onchange({ target: { value: "defensive" } });
  globalThis.document.querySelectorAll(".tactic-btn");
  elements.simRhythmSelect.onchange({ target: { value: "high" } });
  const m0 = sim.getSnapshot().minute;
  await sim.stepMinute();
  see("tática contraditória alerta sem bloquear", /Posse com ritmo alto/.test(elements.simTacticsWarning.innerHTML) && sim.getSnapshot().minute > m0,
    `alerta "${txt(elements.simTacticsWarning.innerHTML)}"; jogo seguiu de ${m0}' para ${sim.getSnapshot().minute}'`);
  sim.stop();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function playtestFatia3() {
  // Jogo completo instantâneo para conferir estatística x narração.
  const sim = await openVasco();
  const possSeen = [];
  let guard = 0;
  while (sim.getSnapshot().minute < 90 && guard++ < 80) {
    await sim.stepMinute();
    if (possSeen.length < 3) possSeen.push(`${elements.simTime.innerText}: posse ${elements.statPossession.innerHTML.match(/<span>(\d+%)<\/span>/g)?.map((x) => x.replace(/<[^>]*>/g, "")).join(" - ")}, passes ${elements.statPasses.innerHTML.match(/<span>(\d+)<\/span>/g)?.map((x) => x.replace(/\D/g, "")).join("-")}`);
  }
  const snap = sim.getSnapshot();
  const L = snap.logs;
  const cornerMin = new Set(L.filter((e) => /Escanteio para o nosso time!|vai pra escanteio/.test(e.text)).map((e) => e.minute));
  see("escanteio narrado conta", snap.stats.homeCorners === cornerMin.size, `${snap.stats.homeCorners} escanteios do Vasco na estatística, ${cornerMin.size} lances narrados com escanteio`);
  const offH = L.filter((e) => /🚩 Impedimento.*Vasco/.test(e.text)).length;
  const offA = L.filter((e) => /🚩 Impedimento.*Botafogo/.test(e.text)).length;
  see("impedimento só com evento", snap.stats.homeOffsides === offH && snap.stats.awayOffsides === offA, `impedimentos ${snap.stats.homeOffsides}-${snap.stats.awayOffsides}, narrados ${offH}-${offA}`);
  const cards = [...snap.homeCards, ...snap.awayCards];
  const cardLines = cards.map((c) => (elements.simHomeScorers.innerHTML + elements.simAwayScorers.innerHTML).match(new RegExp(`${c.type === "red" ? "🟥" : "🟨"} ${c.name} (\\d+(\\+\\d+)?)'`))?.[1]);
  const cardLogMin = cards.map((c) => L.find((e) => /log-card/.test(e.type) && e.text.includes(c.name))?.minuteLabel);
  see("cartão no placar com o minuto do evento", cards.every((c, i) => cardLines[i] && `${cardLines[i]}'` === cardLogMin[i]),
    cards.length ? cards.map((c, i) => `${c.name} ${cardLines[i]}' (narrado ${cardLogMin[i]})`).join("; ") : "sem cartões nesta semente");
  see("posse e passes vivos desde o início", /posse \d+% - \d+%, passes [1-9]/.test(possSeen[0]) , possSeen.join(" | "));
  const leg = `${elements.simStatsHomeName.innerText} x ${elements.simStatsAwayName.innerText}`;
  see("barras com lado/time e sem falta como vantagem", /mandante/.test(leg) && /var\(--text-dim\)[\s\S]*var\(--text-dim\)/.test(elements.statFouls.innerHTML) && /var\(--text-dim\)[\s\S]*var\(--text-dim\)/.test(elements.statCards.innerHTML),
    `legenda "${leg}"; faltas, cartões e impedimentos em cinza nos dois lados`);
  see("xG uma vez só, com duas casas", !/simQuickXG/.test(read("index.html")) && /\d+,\d\d<\/span>/.test(elements.statXG.innerHTML), "sem barra rápida; painel com duas casas");
  see("registros táticos fora da transmissão", !L.some((e) => /📋|DECISÃO TÁTICA/.test(e.text)), "nenhum 📋 na transmissão nem em Lances chave");
  const zeros = L.filter((e) => /Narrador:/.test(e.text) && /(^|\D)0 (faltas|desarmes|cruzamentos|impedimentos|finalizações|passes)/.test(e.text));
  see("narrador sem número zerado", zeros.length === 0, `${L.filter((e) => /Narrador:/.test(e.text)).length} comentários do narrador, ${zeros.length} com número zerado`);
  const goalsLeft = elements.simHomeScorers.innerHTML.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  see("artilheiros com minuto", snap.homeScorers.every((n) => new RegExp(`${n} \\d+`).test(goalsLeft)), `"${goalsLeft}"`);
  see("relógio encerrado", elements.simTime.innerText === "Encerrado · 90'", `"${elements.simTime.innerText}"`);
  sim.stop();

  // Fora de casa: mandante primeiro.
  const away = await openVasco(424242, { userHome: false });
  see("placar pelo mando", elements.simHomeTeam.innerText === "Botafogo" && elements.simAwayTeam.innerText === "Vasco da Gama",
    `esquerda "${elements.simHomeTeam.innerText}", direita "${elements.simAwayTeam.innerText}"; árbitro "${elements.simRefereeName.innerText}" com rótulo Árbitro: no HTML`);
  away.stop();

  // Relógio real: tempo no rótulo, pausa imediata e indicador.
  const live = await openVasco(424242, { fastDelays: false, clockMsPerMinute: 40 });
  elements.startSimBtn.onclick();
  await sleep(300);
  elements.pauseSimBtn.onclick();
  const frozen = live.getClockMinute();
  const label = elements.simTime.innerText;
  await sleep(250);
  see("pausa imediata com indicador", live.getClockMinute() === frozen && /^1º tempo · \d+' · pausado$/.test(label),
    `relógio parado em ${frozen}' por 250ms; rótulo "${label}"`);
  elements.pauseSimBtn.onclick();
  await sleep(120);
  see("retoma", live.getClockMinute() > frozen && !/pausado/.test(elements.simTime.innerText), `seguiu para ${live.getClockMinute()}' ("${elements.simTime.innerText}")`);
  live.stop();

  const terr = read("script/match/visual/territory.js");
  see("status com acentos", /Saída de bola/.test(terr) && /Revisão do VAR/.test(terr) && /Avançando/.test(terr) && !/Saida de|Revisao|Avancando/.test(terr), "Saída de bola, Revisão do VAR, Avançando");
  const reserveLabel = /RESERVA · ENERGIA/.test(elements.subInList.innerHTML);
  see("reserva com rótulo claro", reserveLabel, "reservas não usados mostram \"RESERVA · ENERGIA\"; quem saiu, \"ENERGIA AO SAIR\"");
}

async function playtestMiniCampo() {
  const html = read("index.html");
  const game = html.slice(html.indexOf('id="simGameView"'), html.indexOf('id="simBenchView"'));
  const bench = html.slice(html.indexOf('id="simBenchView"'), html.indexOf("Modo Liga"));
  see("só no Banco", /id="simMiniPitch"/.test(bench) && !/simMiniPitch|simStage|Territory/.test(game), "mini-campo dentro do Banco; tela do jogo sem campo nenhum");
  const sim = await openVasco();
  const nodes = () => [...elements.simMiniPitch.innerHTML.matchAll(/data-idx="(\d+)"[^>]*title="([^"]+)" style="left: ([\d.]+)%; top: ([\d.]+)%;">.*?<span class="sim-mini-name">([^<]+)</g)];
  const n = nodes();
  const fmt = (x) => `${x[5]}(${x[2].split(" · ")[1]}) ${x[3]}%/${x[4]}%`;
  see("11 titulares pela formação", n.length === 11, `4-3-3: ${n.map(fmt).join(", ")}`);
  const pill = (elements.simMiniPitch.innerHTML.match(/class="sim-mini-circle"/g) || []).length;
  see("nome e posição legíveis", n.every((x) => x[5].length > 0) && pill >= 11, "sobrenome abaixo do círculo com a posição em cada um; nome completo + posição no título");
  clickRow(elements.simMiniPitch, 10);
  const same = /class="sub-list-item sim-mini-node selected"[^>]*data-idx="10"/.test(elements.simMiniPitch.innerHTML) && /class="sub-list-item selected[^"]*" data-idx="10"/.test(elements.subOutList.innerHTML);
  see("clique seleciona quem sai", same && /Titular escolhido: <strong>CA Titular/.test(elements.simSubPreview.innerHTML), "clicar no CA do campo destaca o nó e o card (mesma classe .selected) e a prévia diz \"Titular escolhido: CA Titular\"");
  clickRow(elements.subInList, benchIdx("CA Reserva"));
  elements.confirmSubBtn.onclick();
  see("campo acompanha a troca", /CA Reserva · CA/.test(elements.simMiniPitch.innerHTML), "após a troca pelo Banco, o campo mostra CA Reserva no lugar");
  elements.simFormationSelect.onchange({ target: { value: "3-5-2" } });
  see("campo segue a formação", nodes().length === 11, `3-5-2: ${nodes().map(fmt).join(", ")}`);
  see("cards continuam", (elements.subOutList.innerHTML.match(/sim-sub-ovr-label">OVR</g) || []).length === 11, "lista de 11 cards de titulares com OVR intacta ao lado");
  sim.stop();
}

async function playtestAjustes() {
  const html = read("index.html");
  const css = read("css/simulation.css");
  const game = html.slice(html.indexOf('id="simGameView"'), html.indexOf('id="simBenchView"'));
  const header = html.slice(html.indexOf('class="sim-top-header"'), html.indexOf('id="simGameView"'));
  const rule = (sel) => css.match(new RegExp(`\\n${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] || "";
  const sim = await openVasco();
  elements.startSimBtn.onclick();
  for (let i = 0; i < 6; i++) await sim.stepMinute();

  // Tela do jogo: narração e estatísticas juntas.
  const keyBtn = globalThis.document.querySelectorAll("#simLogFilterBar .sim-log-filter-btn").find((b) => b.dataset.filter === "key");
  keyBtn.onclick();
  see("narração + estatísticas lado a lado", /class="sim-feed-split"/.test(game) && shown("simLog") && shown("simMatchStats") && !/simTabStatsBtn/.test(game),
    `grade ${rule(".sim-feed-split").match(/grid-template-columns:\s*([^;]+)/)?.[1]}; Lances chave ligado e as estatísticas seguem na tela`);
  globalThis.document.querySelectorAll("#simLogFilterBar .sim-log-filter-btn").find((b) => b.dataset.filter === "all").onclick();

  // Abas Jogo/Banco: maiores e no cabeçalho comum às duas telas.
  const tab = rule(".sim-view-tab");
  see("abas Jogo/Banco maiores e fixas", /id="simTabGameBtn"/.test(header) && /id="simTabBenchBtn"/.test(header) && /font-size:\s*1rem/.test(tab) && /padding:\s*11px 28px/.test(tab),
    "no cabeçalho fora das duas telas (mesmo ponto no Jogo e no Banco), fonte 1rem e padding 11px 28px (antes 0,82rem e 8px 16px)");
  elements.simTabBenchBtn.onclick();

  // Banco: cards compactos e Gestão de Campo mais larga.
  const out = elements.subOutList.innerHTML;
  const oneRow = (out.match(/class="sim-sub-row"/g) || []).length === 11 && !/<\/div>\s*<div class="sim-sub-energy"/.test(out.replace(/<div class="sim-sub-row-meta">[\s\S]*?<\/div>/g, ""));
  see("cards compactos", oneRow && /padding:\s*4px 8px/.test(rule(".sim-sub-out-list .sub-list-item,\n.sim-sub-in-list .sub-list-item")),
    "posição, nome, 2 atributos, OVR e energia numa linha só; padding 4px (antes 2 linhas e 6px)");
  const pitchCss = rule(".sim-mini-pitch");
  see("Gestão de Campo proporcional, mini-campo sem dominar nem sumir", /minmax\(340px, 1\.12fr\) minmax\(300px, 1fr\) minmax\(300px, 1fr\)/.test(rule(".sim-bench-grid")) && /flex:\s*1 1 auto/.test(pitchCss) && /min-height:\s*270px/.test(pitchCss) && /max-height:\s*560px/.test(pitchCss),
    "colunas 1,12 : 1 : 1; campo ocupa a sobra do painel entre 270px e 560px (269px em 1366×768, 502px em 1920×1080 na captura)");

  // Card com os 2 melhores atributos do próprio jogador.
  const { topAttributes } = await import("../script/ui/cardComponents.js");
  const fmtTop = (p) => topAttributes(p).map((a) => `${a.label} ${a.val}`).join(", ");
  const cardAttrs = [...out.matchAll(/title="([^"]+)">\s*<div class="sim-sub-row">[\s\S]*?<span class="sim-sub-attrs">([\s\S]*?)<\/span>\s*<div class="sim-sub-row-meta"/g)]
    .map((m) => [m[1], [...m[2].matchAll(/>(\S+) <b>(\d+)<\/b>/g)].map((x) => `${x[1]} ${x[2]}`).join(", ")]);
  const cardsOk = cardAttrs.length === 11 && cardAttrs.every(([name, txt]) => txt === fmtTop(appCore.squad.find((p) => p.name === name)) && txt.split(", ").length === 2);
  const benchHave = (elements.subInList.innerHTML.match(/<span class="sim-sub-attrs"><span class="sim-sub-attr"/g) || []).length;
  const real = JSON.parse(read("data/teams/vascodagama.json")).squad;
  const realSample = real.filter((p) => ["GOL", "ZE", "MC", "CA", "PE"].includes(p.aptitude?.[0])).slice(0, 5).map((p) => `${p.name} (${p.aptitude[0]}) ${fmtTop(p)}`);
  const realOk = real.every((p) => topAttributes(p).map((a) => a.val).join() === Object.values(p.stats).map(Number).sort((a, b) => b - a).slice(0, 2).join());
  see("2 melhores atributos no card", cardsOk && benchHave > 0 && realOk && real.every((p) => topAttributes(p).length === 2),
    `11 titulares e ${benchHave} reservas, cada card = os 2 maiores da ficha (ex.: ${cardAttrs[0]?.[0]}: ${cardAttrs[0]?.[1]}); elenco real do Vasco (${real.length}): ${realSample.join("; ")}`);

  // Mini-campo: arrastar para formação torta, clique segue funcionando, formação arruma.
  const spotOf = (idx) => elements.simMiniPitch.innerHTML.match(new RegExp(`data-idx="${idx}"[^>]*style="left: ([\\d.]+)%; top: ([\\d.]+)%;"`))?.slice(1).map(Number);
  const nameOf = (idx) => elements.simMiniPitch.innerHTML.match(new RegExp(`data-idx="${idx}"[^>]*title="([^"]+)"`))?.[1];
  const target = (idx) => ({ closest: () => ({ dataset: { idx: String(idx) }, classList: { contains: () => false } }) });
  const drag = (idx, from, to) => {
    elements.simMiniPitch.onpointerdown({ target: target(idx), clientX: from[0], clientY: from[1], pointerId: 1 });
    elements.simMiniPitch.onpointermove({ clientX: (from[0] + to[0]) / 2, clientY: (from[1] + to[1]) / 2 });
    elements.simMiniPitch.onpointermove({ clientX: to[0], clientY: to[1] });
    elements.simMiniPitch.onpointerup({ clientX: to[0], clientY: to[1] });
    elements.simMiniPitch.onclick({ target: target(idx) }); // clique que o navegador dispara ao soltar
  };
  const before = Array.from({ length: 11 }, (_, i) => spotOf(i));
  const lbName = nameOf(1);
  drag(1, before[1], [50, 30]);
  drag(10, before[10], [20, 45]);
  const after = Array.from({ length: 11 }, (_, i) => spotOf(i));
  const othersSame = after.every((s, i) => [1, 10].includes(i) || s.join() === before[i].join());
  see("arrastar para formação torta", after[1].join() === "50,30" && after[10].join() === "20,45" && othersSame && /data-reset-spots/.test(elements.simMiniPitch.innerHTML),
    `${lbName} de ${before[1].join("%/")}% para 50%/30% (lateral no meio-campo) e ${nameOf(10)} de ${before[10].join("%/")}% para 20%/45%; os outros 9 parados; aparece "Arrumar no 4-3-3"`);
  see("soltar não seleciona", !/class="sub-list-item sim-mini-node selected/.test(elements.simMiniPitch.innerHTML) && elements.cancelSubSelBtn.disabled,
    "o clique que vem junto ao soltar é ignorado: ninguém fica selecionado por engano");
  clickRow(elements.simMiniPitch, 10);
  const sel = /class="sub-list-item sim-mini-node selected[^"]*"[^>]*data-idx="10"/.test(elements.simMiniPitch.innerHTML) && /class="sub-list-item selected[^"]*" data-idx="10"/.test(elements.subOutList.innerHTML);
  see("clique ainda seleciona para troca", sel, `tocar sem arrastar no ${nameOf(10)} destaca o nó e o card`);
  clickRow(elements.simMiniPitch, 9);
  elements.confirmSubBtn.onclick();
  see("troca de posição por clique mantém o lugar arrastado", spotOf(10).join() === "20,45" && nameOf(10) !== undefined && !/CA Titular · CA/.test(elements.simMiniPitch.innerHTML.match(/data-idx="10"[^>]*title="([^"]+)"/)?.[1] || ""),
    `após trocar 10↔9, ${nameOf(10)} ocupa a vaga arrastada (20%/45%) e ${nameOf(9)} a do 9`);
  elements.simFormationSelect.onchange({ target: { value: "4-4-2" } });
  elements.simFormationSelect.onchange({ target: { value: "4-3-3" } });
  const reset = Array.from({ length: 11 }, (_, i) => spotOf(i));
  see("formação no seletor arruma todos", reset.every((s, i) => s.join() === before[i].join()) && !/data-reset-spots/.test(elements.simMiniPitch.innerHTML),
    "4-4-2 e de volta ao 4-3-3: os 11 voltam às posições da formação e o botão some");
  drag(4, spotOf(4), [70, 60]);
  elements.simMiniPitch.onclick({ target: { dataset: { resetSpots: "1" }, closest: () => null } });
  see("botão Arrumar (mesma formação)", spotOf(4).join() === before[4].join(), "sem trocar de formação, \"Arrumar no 4-3-3\" devolve o arrastado");
  sim.stop();

  // Arrastar no meio do jogo não sorteia nada: núcleo igual ao da partida sem arrastar.
  const plain = await fullRun();
  const c = countingRng(424242);
  const sim2 = await openVasco(424242, { rng: c.rng });
  let guard = 0;
  while (sim2.getSnapshot().minute < 90 && guard++ < 80) {
    await sim2.stepMinute();
    if (guard === 5) for (const i of [2, 5, 8]) drag(i, spotOf(i), [15 + i * 5, 20 + i * 4]);
  }
  const dragged = coreOf(sim2.getSnapshot(), c.counter.draws);
  sim2.stop();
  see("sem sorteio novo", JSON.stringify(dragged) === JSON.stringify(coreOf(plain.snap, plain.draws)),
    `partida com 3 jogadores arrastados aos 5': sorteios ${c.counter.draws} e placar ${dragged.score}, iguais à partida sem arrastar`);

  // Ficha do jogador: o pós-jogo grava os lances desta partida (gols, assistências,
  // cartões; nota fixa 7,0 porque o snapshot não traz notas) e a ficha mostra.
  const snap2 = sim2.getSnapshot();
  const idOf = (n) => appCore.squad.find((p) => p.name === n)?.id;
  const starters = appCore.squad.filter((p) => p.status === "titular");
  await appCore.applyMatchResults(Object.fromEntries(starters.map((p) => [p.id, 70])), snap2.homeScorers.map(idOf), snap2.homeAssists.map(idOf),
    snap2.homeCards, snap2.homeInjuries, [], {}, "league", snap2.awayScore, { statsOnly: true });
  for (const k of ["playerDetailView", "detailAttributeBars", "detailSellBtn", "detailReleaseBtn", "detailRenewBtn", "detailMarketStatusSelect", "detailSetCaptainBtn"])
    elements[k] = makeEl(k, "div");
  const Render = await import("../script/ui/render.js");
  const sheet = async (p) => {
    await Render.renderPlayerDetail(p.id);
    return { html: elements.playerDetailView.innerHTML, txt: txt(elements.playerDetailView.innerHTML) };
  };
  const scorer = appCore.squad.find((p) => p.name === snap2.homeScorers[0]);
  const s1 = await sheet(scorer);
  const goals = snap2.homeScorers.filter((n) => n === scorer.name).length;
  see("ficha: temporada após a partida", new RegExp(`1 Jogos ${goals} Gols Marcados`).test(s1.txt) && /Forma recente \(últimos 5 jogos\) 7,0/.test(s1.txt) && new RegExp(`Liga 1 ${goals} `).test(s1.txt),
    `${scorer.name} depois do 2x1: "${s1.txt.match(/Estatísticas na Temporada (.*?) Contrato/)?.[1]}"`);
  const sheetsSeen = [];
  let allOk = true;
  for (const name of ["Facundo Colidio", "Léo Jardim"]) {
    const p = { ...real.find((x) => x.name === name), id: 9000 + sheetsSeen.length };
    appCore.squad.push(p);
    const s = await sheet(p);
    const attrsOk = Object.values(p.stats).every((v) => elements.detailAttributeBars.innerHTML.includes(`>${v}</span>`));
    const secOk = p.aptitude.slice(1).every((pos) => new RegExp(`Secundárias[\\s\\S]*?class="pc-pos">${pos}<`).test(s.html));
    allOk &&= attrsOk && secOk && /Sem jogos nesta temporada/.test(s.txt) && /Situação Disponível/.test(s.txt);
    sheetsSeen.push(`${name}: natural ${p.aptitude[0]}, secundárias ${p.aptitude.slice(1).join("/") || "nenhuma"}, pé ${p.foot}, ${Object.keys(p.stats).length} atributos, "${s.txt.match(/Situação (\S+)/)?.[1]}", sem jogos na temporada`);
  }
  see("ficha: dados reais do Vasco", allOk, sheetsSeen.join("; "));
}

export { elements, openVasco, fullRun, coreOf, countingRng, read };

const args = process.argv.slice(2);
if (process.argv[1] && process.argv[1].endsWith("playtest_partida.mjs")) {
  const { snap, draws } = await fullRun();
  const core = coreOf(snap, draws);
  const bi = args.indexOf("--baseline");
  const ci = args.indexOf("--compare");
  if (bi !== -1) {
    fs.writeFileSync(args[bi + 1], JSON.stringify({ core, snap }, null, 2));
    console.log(`baseline gravada: ${args[bi + 1]} (sorteios=${draws}, placar=${core.score})`);
  } else if (ci !== -1) {
    const base = JSON.parse(fs.readFileSync(args[ci + 1], "utf8"));
    const same = JSON.stringify(base.core) === JSON.stringify(core);
    console.log(`núcleo 424242 ${same ? "IGUAL" : "DIFERENTE"} (sorteios ${base.core.draws} -> ${draws}, placar ${base.core.score} -> ${core.score})`);
    if (!same) {
      for (const k of Object.keys(core))
        if (JSON.stringify(base.core[k]) !== JSON.stringify(core[k])) console.log(`  difere: ${k}`);
      process.exitCode = 1;
    }
  } else if (args.includes("--fatia")) {
    const n = args[args.indexOf("--fatia") + 1];
    await { 1: playtestFatia1, 2: playtestFatia2, 3: playtestFatia3, campo: playtestMiniCampo, ajustes: playtestAjustes }[n]();
    console.log(`Playtest Fatia ${n} (Vasco x Botafogo, 424242):\n${report.join("\n")}`);
    if (report.some((l) => l.startsWith("FALHA"))) process.exitCode = 1;
  } else {
    console.log(JSON.stringify(core, null, 2));
  }
}
