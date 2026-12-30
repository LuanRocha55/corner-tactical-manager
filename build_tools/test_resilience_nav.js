const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

function createMockClassList() {
  const classes = new Set();
  return {
    add: (...names) => names.forEach((n) => classes.add(n)),
    remove: (...names) => names.forEach((n) => classes.delete(n)),
    toggle: (name, force) => {
      if (force === undefined) {
        if (classes.has(name)) {
          classes.delete(name);
          return false;
        }
        classes.add(name);
        return true;
      }
      if (force) classes.add(name);
      else classes.delete(name);
      return Boolean(force);
    },
    contains: (name) => classes.has(name),
    toArray: () => Array.from(classes),
  };
}

function createMockElement(tag = "div", id = "") {
  const attrs = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    dataset: {},
    style: {},
    value: "",
    innerText: "",
    textContent: "",
    innerHTML: "",
    scrollTop: 0,
    scrollLeft: 0,
    className: "",
    children: [],
    classList: createMockClassList(),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    addEventListener: () => {},
    removeEventListener: () => {},
    appendChild: (child) => {
      el.children.push(child);
      return child;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  return el;
}

function createMockDom() {
  const viewIds = [
    "boardView",
    "tableView",
    "simulationView",
    "dashboardView",
    "leagueView",
    "internationalView",
    "teamStatsView",
    "transferView",
    "inboxView",
    "playerDetailView",
    "negotiationView",
    "trainingView",
    "financeView",
  ];
  const screenIds = [
    "mainMenuScreen",
    "coachCreationScreen",
    "teamSelectionScreen",
    "mainApp",
  ];
  const extraIds = [
    "navPitchBtn",
    "navTableBtn",
    "navTrainingBtn",
    "formationSelect",
    "newsFeed",
    "calendarGrid",
    "calendarMonthTitle",
    "dashTeamName",
    "dashCoachName",
    "dashGameDate",
    "dashBudget",
    "dashTeamLogo",
    "squadHighlights",
    "rosterTableBody",
    "navTransferDashboardBtn",
    "tabTournament",
    "simRoundBtn",
    "leagueCurrentRound",
  ];

  const byId = new Map();
  [...viewIds, ...screenIds, ...extraIds].forEach((id) => {
    byId.set(id, createMockElement("div", id));
  });

  const globalHeader = createMockElement("header", "");
  const mainContent = createMockElement("main", "");
  const navViews = [
    "dashboard",
    "pitch",
    "table",
    "training",
    "league",
    "international",
    "transfer",
    "finance",
    "teamStats",
    "inbox",
  ];
  const navButtons = navViews.map((v) => {
    const b = createMockElement("button", "");
    b.dataset.nav = v;
    return b;
  });
  const modal = createMockElement("div", "customModal");
  const modalContent = createMockElement("div", "");
  modal.querySelector = (selector) =>
    selector === ".modal-content" ? modalContent : null;
  const modalOk = createMockElement("button", "customModalOk");
  let autoDismissModal = true;
  const addModalClass = modal.classList.add;
  modal.classList.add = (...names) => {
    addModalClass(...names);
    if (names.includes("show") && autoDismissModal) {
      queueMicrotask(() => {
        if (modal.classList.contains("show")) modalOk.onclick?.();
      });
    }
  };
  byId.set("customModal", modal);
  byId.set("customModalMessage", createMockElement("div", "customModalMessage"));
  byId.set("customModalInput", createMockElement("input", "customModalInput"));
  byId.set("customModalOk", modalOk);
  byId.set("customModalCancel", createMockElement("button", "customModalCancel"));
  const eventListeners = new Map();

  const mockDocument = {
    body: createMockElement("body", ""),
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => createMockElement(tag, ""),
    addEventListener: (type, listener) => {
      if (!eventListeners.has(type)) eventListeners.set(type, new Set());
      eventListeners.get(type).add(listener);
    },
    removeEventListener: (type, listener) => {
      eventListeners.get(type)?.delete(listener);
    },
    dispatchEvent: (event) => {
      eventListeners.get(event.type)?.forEach((listener) => listener(event));
    },
    querySelector: (selector) => {
      if (selector === "#mainApp .app-header") return globalHeader;
      if (selector === ".main-content") return mainContent;
      if (selector === '#globalNavBar .global-nav-btn[data-nav="inbox"]') {
        return navButtons.find((b) => b.dataset.nav === "inbox") || null;
      }
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector === "#globalNavBar .global-nav-btn") return navButtons;
      return [];
    },
  };

  return {
    byId,
    globalHeader,
    mainContent,
    navButtons,
    mockDocument,
    setModalAutoDismiss: (value) => {
      autoDismissModal = Boolean(value);
    },
  };
}

function createMockLocalStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key: (i) => Array.from(store.keys())[i] ?? null,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(String(k), String(v));
    },
    removeItem: (k) => {
      store.delete(String(k));
    },
    clear: () => {
      store.clear();
    },
    _dump: () => store,
  };
}

function createMockIdb() {
  const backing = new Map();
  let shouldFail = false;

  return {
    setFail: (v) => {
      shouldFail = Boolean(v);
    },
    wipe: () => {
      backing.clear();
    },
    _dump: () => backing,
    async get(key) {
      if (shouldFail) throw new Error("IDB unavailable");
      return backing.has(key) ? structuredClone(backing.get(key)) : undefined;
    },
    async set(key, value) {
      if (shouldFail) throw new Error("IDB unavailable");
      backing.set(key, structuredClone(value));
    },
    async del(key) {
      if (shouldFail) throw new Error("IDB unavailable");
      backing.delete(key);
    },
    async clear() {
      if (shouldFail) throw new Error("IDB unavailable");
      backing.clear();
    },
  };
}

// Install global browser mocks before importing browser ES modules
const mockLs = createMockLocalStorage();
const mockIdb = createMockIdb();
const mockDom = createMockDom();

globalThis.localStorage = mockLs;
globalThis.document = mockDom.mockDocument;
globalThis.window = {
  idbKeyval: mockIdb,
  localStorage: mockLs,
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  lucide: null,
};

const realTeamsList = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../data/teamsList.json"), "utf8"),
);
globalThis.fetch = async (url) => {
  if (String(url).includes("teamsList.json")) {
    return {
      ok: true,
      async json() {
        return realTeamsList;
      },
    };
  }
  return { ok: false, status: 404, async json() { return null; } };
};

const storageUrl = pathToFileURL(
  path.resolve(__dirname, "../script/core/appStorage.js"),
).href;
const viewsUrl = pathToFileURL(
  path.resolve(__dirname, "../script/ui/views.js"),
).href;
const leagueCoreUrl = pathToFileURL(
  path.resolve(__dirname, "../script/league/leagueCore.js"),
).href;
const leagueRendererUrl = pathToFileURL(
  path.resolve(__dirname, "../script/league/leagueRenderer.js"),
).href;
const leagueCatalogUrl = pathToFileURL(
  path.resolve(__dirname, "../script/core/leagueCatalog.js"),
).href;
const squadSyncUrl = pathToFileURL(
  path.resolve(__dirname, "../script/core/squadSync.js"),
).href;
const teamBadgeMapUrl = pathToFileURL(
  path.resolve(__dirname, "../script/core/teamBadgeMap.js"),
).href;
const matchPostGameUrl = pathToFileURL(
  path.resolve(__dirname, "../script/match/matchPostGame.js"),
).href;
const uiGraphicsUrl = pathToFileURL(
  path.resolve(__dirname, "../script/ui/uiGraphics.js"),
).href;
const i18nUrl = pathToFileURL(
  path.resolve(__dirname, "../script/core/i18nPtBr.js"),
).href;
const leagueEventsUrl = pathToFileURL(
  path.resolve(__dirname, "../script/league/leagueEvents.js"),
).href;
const uiModalUrl = pathToFileURL(
  path.resolve(__dirname, "../script/ui/uiModal.js"),
).href;

// Wait-free top-level references resolved inside tests
let StorageMod;
let ViewsMod;
let LeagueCoreMod;
let LeagueRendererMod;
let LeagueCatalogMod;
let SquadSyncMod;
let TeamBadgeMapMod;
let MatchPostGameMod;
let UiGraphicsMod;
let I18nMod;
let LeagueEventsMod;
let UiModalMod;

test.before(async () => {
  StorageMod = (await import(storageUrl)).Storage;
  ViewsMod = await import(viewsUrl);
  LeagueCoreMod = await import(leagueCoreUrl);
  LeagueRendererMod = await import(leagueRendererUrl);
  LeagueCatalogMod = await import(leagueCatalogUrl);
  SquadSyncMod = await import(squadSyncUrl);
  TeamBadgeMapMod = await import(teamBadgeMapUrl);
  MatchPostGameMod = await import(matchPostGameUrl);
  UiGraphicsMod = await import(uiGraphicsUrl);
  I18nMod = await import(i18nUrl);
  LeagueEventsMod = await import(leagueEventsUrl);
  UiModalMod = await import(uiModalUrl);
});

test("Storage: cria slots únicos mesmo no mesmo milissegundo e isola dados entre carreiras", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();

  const id1 = await StorageMod.createSlot("Carreira A", "vasco.json", "Vasco");
  const id2 = await StorageMod.createSlot("Carreira B", "palmeiras.json", "Palmeiras");
  assert.notEqual(id1, id2);

  await StorageMod.setActiveSlot(id1);
  await StorageMod.saveCoachInfo({ name: "Tecnico A", teamName: "Vasco", teamFile: "vasco.json" });
  await StorageMod.saveSquad([{ id: 1, name: "Léo Jardim", ovr: 79 }]);

  await StorageMod.setActiveSlot(id2);
  await StorageMod.saveCoachInfo({ name: "Tecnico B", teamName: "Palmeiras", teamFile: "palmeiras.json" });
  await StorageMod.saveSquad([{ id: 2, name: "Weverton", ovr: 82 }]);

  await StorageMod.setActiveSlot(id1);
  assert.equal((await StorageMod.getCoachInfo()).name, "Tecnico A");
  assert.equal((await StorageMod.getSquad())[0].name, "Léo Jardim");

  await StorageMod.setActiveSlot(id2);
  assert.equal((await StorageMod.getCoachInfo()).name, "Tecnico B");
  assert.equal((await StorageMod.getSquad())[0].name, "Weverton");

  // Excluir slot 1 remove chaves no IDB e no espelho localStorage
  await StorageMod.deleteSlot(id1);
  const remainingSlots = await StorageMod.getSlots();
  assert.equal(remainingSlots.length, 1);
  assert.equal(remainingSlots[0].id, id2);
  assert.equal(mockLs.getItem(`ctm_bk_${id1}_coachInfo`), null);
  assert.equal(mockIdb._dump().has(`${id1}_coachInfo`), false);
});

test("Storage: sobrevive a falha total do IndexedDB usando espelho localStorage + memória", async () => {
  await StorageMod.clearAll();
  mockIdb.setFail(true);

  const slotId = await StorageMod.createSlot("Offline Save", "flamengo.json", "Flamengo");
  await StorageMod.saveCoachInfo({ name: "Filipe Luís", teamName: "Flamengo", teamFile: "flamengo.json" });
  await StorageMod.saveSquad([{ id: 10, name: "Arrascaeta", ovr: 84 }]);

  assert.equal((await StorageMod.getCoachInfo()).name, "Filipe Luís");
  assert.equal((await StorageMod.getSquad())[0].name, "Arrascaeta");

  const status = await StorageMod.getPersistenceStatus();
  assert.equal(status.idbHealthy, false);
  assert.equal(status.mirrorAvailable, true);
  assert.equal(status.slotCount, 1);

  mockIdb.setFail(false);
  await StorageMod.deleteSlot(slotId);
});

test("Storage: auto-repara IndexedDB vazio recuperando dados do espelho localStorage e ignora espelho corrompido", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();

  const slotId = await StorageMod.createSlot("AutoHeal", "botafogo.json", "Botafogo");
  await StorageMod.saveCoachInfo({ name: "Artur Jorge", teamName: "Botafogo", teamFile: "botafogo.json" });
  await StorageMod.saveSquad([{ id: 7, name: "Luiz Henrique", ovr: 80 }]);

  // Simula perda apenas do IndexedDB (cache do IDB apagado)
  mockIdb.wipe();
  assert.equal(mockIdb._dump().size, 0);

  // Leitura deve recuperar do localStorage mirror E re-hidratar o IDB!
  const recoveredCoach = await StorageMod.getCoachInfo();
  const recoveredSquad = await StorageMod.getSquad();
  assert.equal(recoveredCoach.name, "Artur Jorge");
  assert.equal(recoveredSquad[0].name, "Luiz Henrique");
  assert.equal(mockIdb._dump().get(`${slotId}_coachInfo`).name, "Artur Jorge");

  // Injeta JSON corrompido no localStorage de outro slot sem derrubar a leitura
  mockIdb.wipe();
  mockLs.setItem(`ctm_bk_${slotId}_leagueData`, "{json_quebrado");
  await StorageMod.setActiveSlot(slotId);
  // Remove da memória também para forçar leitura do mirror corrompido
  await StorageMod.saveLeagueData(null);
  mockLs.setItem(`ctm_bk_${slotId}_leagueData`, "{json_quebrado");
  const league = await StorageMod.getLeagueData();
  assert.equal(league, null);
  assert.equal(mockLs.getItem(`ctm_bk_${slotId}_leagueData`), null);
});

test("Storage: exportFullBackup + clearAll + importSaveBundle restaura múltiplas carreiras intactas", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();

  const s1 = await StorageMod.createSlot("Save 1", "vasco.json", "Vasco");
  await StorageMod.saveCoachInfo({ name: "T1", teamName: "Vasco", teamFile: "vasco.json", budget: 50000000 });
  await StorageMod.saveSquad([{ id: 1, name: "Vegetti", ovr: 79 }]);
  await StorageMod.appendInboxMessage({ id: "msg-1", title: "Bem-vindo", desc: "Estreia no comando" });

  const s2 = await StorageMod.createSlot("Save 2", "real_madrid.json", "Real Madrid");
  await StorageMod.saveCoachInfo({ name: "T2", teamName: "Real Madrid", teamFile: "real_madrid.json", budget: 250000000 });
  await StorageMod.saveSquad([{ id: 2, name: "Vinicius Jr", ovr: 90 }]);

  await StorageMod.setActiveSlot(s1);
  const fullBackup = await StorageMod.exportFullBackup();
  assert.equal(fullBackup.format, "ctm-full-backup");
  assert.equal(fullBackup.slots.length, 2);

  // Limpa tudo (simulando limpeza completa de cache/storage do navegador)
  await StorageMod.clearAll();
  assert.equal((await StorageMod.getSlots()).length, 0);

  const importRes = await StorageMod.importSaveBundle(JSON.stringify(fullBackup));
  assert.equal(importRes.type, "full");
  assert.equal(importRes.count, 2);

  const restoredSlots = await StorageMod.getSlots();
  assert.equal(restoredSlots.length, 2);

  // Verifica que o slot ativo restaurado aponta para Vasco (s1 original)
  const activeCoach = await StorageMod.getCoachInfo();
  assert.equal(activeCoach.teamName, "Vasco");
  const activeInbox = await StorageMod.getInbox();
  assert.equal(activeInbox.length, 1);
  assert.equal(activeInbox[0].title, "Bem-vindo");

  // Verifica o segundo slot restaurado
  const otherSlot = restoredSlots.find((s) => s.teamName === "Real Madrid");
  assert.ok(otherSlot);
  await StorageMod.setActiveSlot(otherSlot.id);
  assert.equal((await StorageMod.getSquad())[0].name, "Vinicius Jr");
});

test("Storage: importSaveBundle importa save legado v1 e rejeita arquivos inválidos", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();

  await assert.rejects(() => StorageMod.importSaveBundle("{invalido"), /inválido|corrompido/i);
  await assert.rejects(() => StorageMod.importSaveBundle({ foo: "bar" }), /não contém/i);

  const legacySave = {
    squad: [{ id: 99, name: "Coutinho", ovr: 78 }],
    formations: { "4-3-3": [{ pos: "GOL", top: 50, left: 8 }] },
    coach: { name: "Carille", teamName: "Vasco", teamFile: "vasco.json" },
    currentTeamFile: "vasco.json",
    currentFormation: "4-3-3",
    inboxMessages: [{ id: "m1", title: "Aviso", desc: "Teste" }],
  };

  const singleRes = await StorageMod.importSaveBundle(legacySave);
  assert.equal(singleRes.type, "single");
  assert.equal(singleRes.playerCount, 1);
  assert.equal((await StorageMod.getCoachInfo()).name, "Carille");
  assert.equal((await StorageMod.getCurrentFormation()), "4-3-3");

  // Se o arquivo de debug real do usuário existir na raiz, valida compatibilidade real
  const realSavePath = path.resolve(__dirname, "../fut_dashboard_save_1796666247557.json");
  if (fs.existsSync(realSavePath)) {
    const rawReal = fs.readFileSync(realSavePath, "utf8");
    const realRes = await StorageMod.importSaveBundle(rawReal);
    assert.equal(realRes.type, "single");
    assert.ok(realRes.playerCount > 0);
  }
});

test("Storage: appendInboxMessage deduplica por id+data e respeita limite de 120 mensagens", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  await StorageMod.createSlot("InboxTest", "vasco.json", "Vasco");

  await StorageMod.appendInboxMessage({ id: "dup", savedDate: "01/07/2024", title: "Unico", desc: "A" });
  await StorageMod.appendInboxMessage({ id: "dup", savedDate: "01/07/2024", title: "Duplicado", desc: "B" });

  let inbox = await StorageMod.getInbox();
  assert.equal(inbox.length, 1);

  for (let i = 0; i < 130; i++) {
    await StorageMod.appendInboxMessage({ id: `m-${i}`, savedDate: "02/07/2024", title: `Msg ${i}`, desc: "x" });
  }
  inbox = await StorageMod.getInbox();
  assert.equal(inbox.length, 120);
  assert.equal(inbox[inbox.length - 1].id, "m-129");
});

test("Navigation: switchMainView alterna corretamente todas as 13 telas, cabeçalho e fallback desconhecido", () => {
  ViewsMod.resetViewState();

  const viewToElementId = {
    dashboard: "dashboardView",
    pitch: "boardView",
    table: "tableView",
    training: "trainingView",
    league: "leagueView",
    international: "internationalView",
    transfer: "transferView",
    finance: "financeView",
    teamStats: "teamStatsView",
    inbox: "inboxView",
    simulation: "simulationView",
    playerDetail: "playerDetailView",
    negotiation: "negotiationView",
  };

  for (const [view, elId] of Object.entries(viewToElementId)) {
    mockDom.mainContent.scrollTop = 180;
    ViewsMod.switchMainView(view);

    assert.equal(ViewsMod.getCurrentView(), view);
    assert.equal(mockDom.mainContent.scrollTop, 0);

    for (const [otherView, otherElId] of Object.entries(viewToElementId)) {
      // Painel (16/12) e Mercado (17/12) são grades sem rolagem, como as telas da partida.
      const expectedDisplay = otherView === view ? (["dashboard", "transfer"].includes(view) ? "grid" : "block") : "none";
      assert.equal(
        mockDom.byId.get(otherElId).style.display,
        expectedDisplay,
        `Elemento ${otherElId} deve estar ${expectedDisplay} na view ${view}`,
      );
    }

    // Ficha do jogador (29/12) mostra o cabeçalho do jogo, como as telas novas.
    const expectsHiddenHeader = view === "simulation";
    assert.equal(mockDom.globalHeader.style.display, expectsHiddenHeader ? "none" : "flex");

    // Global nav active state
    const matchingNavBtn = mockDom.navButtons.find((b) => b.dataset.nav === view);
    if (matchingNavBtn) {
      assert.equal(matchingNavBtn.classList.contains("active"), true);
      assert.equal(matchingNavBtn.getAttribute("aria-current"), "page");
    }
  }

  // View desconhecida deve resolver para dashboard E mostrar #dashboardView
  ViewsMod.switchMainView("tela_inexistente");
  assert.equal(ViewsMod.getCurrentView(), "dashboard");
  assert.equal(mockDom.byId.get("dashboardView").style.display, "grid");
  const dashNavBtn = mockDom.navButtons.find((b) => b.dataset.nav === "dashboard");
  assert.equal(dashNavBtn.classList.contains("active"), true);
});

test("Navigation: goBackView ignora views não retornáveis e showScreen alterna telas principais com fallback seguro", () => {
  ViewsMod.resetViewState();

  ViewsMod.switchMainView("table");
  ViewsMod.switchMainView("playerDetail");
  ViewsMod.switchMainView("negotiation");
  ViewsMod.goBackView("dashboard");
  assert.equal(ViewsMod.getCurrentView(), "table");

  ViewsMod.switchMainView("simulation");
  ViewsMod.goBackView("dashboard");
  assert.equal(ViewsMod.getCurrentView(), "table");

  ViewsMod.showScreen("teamSelectionScreen");
  assert.equal(mockDom.byId.get("teamSelectionScreen").style.display, "flex");
  assert.equal(mockDom.byId.get("mainMenuScreen").style.display, "none");
  assert.equal(mockDom.byId.get("mainApp").style.display, "none");

  ViewsMod.switchMainView("finance");
  assert.equal(ViewsMod.getCurrentView(), "finance");

  // Voltar ao menu principal reseta view interna e cai com segurança em caso de tela inválida
  ViewsMod.showScreen("telaDesconhecida");
  assert.equal(mockDom.byId.get("mainMenuScreen").style.display, "flex");
  assert.equal(ViewsMod.getCurrentView(), "dashboard");
});

test("League: resolveLeagueCountry distingue Brasileirão Série A da Serie A italiana e nomeia copas", () => {
  assert.equal(LeagueCoreMod.resolveLeagueCountry("Brasileirão Série A"), "brasil");
  assert.equal(LeagueCoreMod.resolveLeagueCountry("Serie A Enilive"), "italia");
  assert.equal(LeagueCoreMod.isSouthAmericanLeague("Brasileirão Série A"), true);
  assert.equal(LeagueCoreMod.isEuropeanLeague("Brasileirão Série A"), false);
  assert.equal(LeagueCoreMod.isSouthAmericanLeague("Serie A Enilive"), false);
  assert.equal(LeagueCoreMod.isEuropeanLeague("Serie A Enilive"), true);
  assert.equal(LeagueCoreMod.getNationalCupName("Brasileirão Série A"), "Copa do Brasil");
  assert.equal(LeagueCoreMod.getNationalCupName("Premier League"), "FA Cup");
  assert.equal(LeagueCoreMod.getNationalCupName("Serie A Enilive"), "Coppa Italia");
});

test("League: autoInitLeague para Vasco da Gama conecta Série A + Série B e gera Copa do Brasil 32 clubes 100% brasileira", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  StorageMod.invalidateTeamsListCache();

  const vascoMeta = realTeamsList.find(
    (t) => t.name.toLowerCase().includes("vasco") && t.league === "Brasileirão Série A",
  );
  assert.ok(vascoMeta, "Vasco precisa existir em data/teamsList.json");

  await StorageMod.createSlot("Vasco Test", vascoMeta.file, vascoMeta.name);
  await StorageMod.setCurrentTeamFile(vascoMeta.file);

  assert.equal(await LeagueCoreMod.getAutoLeagueType(), "br");
  await LeagueCoreMod.autoInitLeague();

  const leagueData = await StorageMod.getLeagueData();
  assert.ok(leagueData);
  assert.equal(leagueData.type, "br");
  assert.equal(leagueData.startMonth, 0);
  assert.equal(leagueData.divisions.length, 2);
  assert.equal(leagueData.divisions[0].name, "Brasileirão Série A");
  assert.equal(leagueData.divisions[1].name, "Brasileirão Série B");
  assert.equal(leagueData.divisions[0].table.length, 20);
  assert.equal(leagueData.divisions[1].table.length, 20);
  assert.equal(leagueData.continentalCup.name, "Copa Libertadores");
  assert.equal(leagueData.cup.name, "Copa do Brasil");
  assert.equal(leagueData.cup.teams.length, 32);

  const byFile = new Map(realTeamsList.map((t) => [t.file, t]));
  const foreignInCup = leagueData.cup.teams.filter((ct) => {
    const l = byFile.get(ct.id)?.league;
    return l !== "Brasileirão Série A" && l !== "Brasileirão Série B";
  });
  assert.equal(foreignInCup.length, 0);
});

test("League: carreira na Brasileirão Série B conecta 2 divisões e abre direto na Série B", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  StorageMod.invalidateTeamsListCache();

  const fortMeta = realTeamsList.find(
    (t) => t.name === "Fortaleza" && t.league === "Brasileirão Série B",
  );
  assert.ok(fortMeta, "Fortaleza precisa existir na Brasileirão Série B em data/teamsList.json");

  await StorageMod.createSlot("Fortaleza Test", fortMeta.file, fortMeta.name);
  await StorageMod.setCurrentTeamFile(fortMeta.file);

  assert.equal(await LeagueCoreMod.getAutoLeagueType(), "br");
  await LeagueCoreMod.autoInitLeague();

  const leagueData = await StorageMod.getLeagueData();
  assert.equal(leagueData.divisions.length, 2);
  assert.equal(leagueData.divisions[0].name, "Brasileirão Série A");
  assert.equal(leagueData.divisions[1].name, "Brasileirão Série B");
  assert.equal(leagueData.divisions[1].table.some((t) => t.isUser && t.id === fortMeta.file), true);
  assert.equal(LeagueRendererMod.currentViewDivision, 1);
  assert.equal(leagueData.cup.name, "Copa do Brasil");
  assert.equal(leagueData.cup.teams.length, 32);

  assert.equal(LeagueCatalogMod.isApiNativeLeague("Brasileirão Série A"), true);
  assert.equal(LeagueCatalogMod.isApiNativeLeague("Brasileirão Série B"), true);
  assert.equal(LeagueCatalogMod.isApiNativeLeague("Premier League"), false);
});

test("League: repairNationalCupIfNeeded corrige save do Vasco contaminado com clubes italianos", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  StorageMod.invalidateTeamsListCache();

  const vascoMeta = realTeamsList.find(
    (t) => t.name.toLowerCase().includes("vasco") && t.league === "Brasileirão Série A",
  );
  const napoliMeta = realTeamsList.find((t) => t.name.includes("Napoli"));
  const bolognaMeta = realTeamsList.find((t) => t.name.includes("Bologna"));
  const interMeta = realTeamsList.find((t) => t.name === "Inter Milan" || t.name.includes("Inter"));
  assert.ok(vascoMeta && napoliMeta && bolognaMeta && interMeta);

  await StorageMod.createSlot("Broken Vasco", vascoMeta.file, vascoMeta.name);
  await StorageMod.setCurrentTeamFile(vascoMeta.file);

  const brokenData = {
    currentRound: 1,
    type: "it",
    startMonth: 7,
    baseYear: 2025,
    seasonName: "2025/26",
    gender: "male",
    divisions: [
      {
        level: 1,
        name: "Brasileirão Série A",
        table: [{ id: vascoMeta.file, name: vascoMeta.name, isUser: true, pts: 0, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0 }],
        rounds: [],
      },
    ],
    cup: {
      currentPhaseIndex: 0,
      phaseNames: ["16 avos (Ida)", "Final"],
      teams: [
        { id: vascoMeta.file, name: vascoMeta.name, ovr: 74 },
        { id: napoliMeta.file, name: napoliMeta.name, ovr: 82 },
        { id: bolognaMeta.file, name: bolognaMeta.name, ovr: 79 },
        { id: interMeta.file, name: interMeta.name, ovr: 85 },
      ],
      phases: [[{ home: bolognaMeta.file, away: vascoMeta.file, played: false, homeScore: null, awayScore: null }]],
      finished: false,
      winner: null,
    },
  };
  await StorageMod.saveLeagueData(brokenData);

  const repaired = await LeagueCoreMod.repairNationalCupIfNeeded(brokenData);
  assert.equal(repaired, true);

  const fixed = await StorageMod.getLeagueData();
  assert.equal(fixed.type, "br");
  assert.equal(fixed.startMonth, 0);
  assert.equal(fixed.seasonName, "2026");
  assert.equal(fixed.divisions.length, 2);
  assert.equal(fixed.divisions[1].name, "Brasileirão Série B");
  assert.equal(fixed.cup.name, "Copa do Brasil");
  assert.equal(fixed.cup.teams.length, 32);

  const byFile = new Map(realTeamsList.map((t) => [t.file, t]));
  assert.equal(
    fixed.cup.teams.some((ct) => LeagueCoreMod.resolveLeagueCountry(byFile.get(ct.id)?.league) !== "brasil"),
    false,
  );
});

test("League: getStandingsZones gera faixas no padrão EA FC sem sobreposição", () => {
  const assertNoOverlap = (zones, len) => {
    for (let i = 0; i < zones.length; i++) {
      assert.ok(zones[i].startIdx >= 0 && zones[i].endIdx < len);
      assert.ok(zones[i].startIdx <= zones[i].endIdx);
      if (i > 0) assert.ok(zones[i].startIdx > zones[i - 1].endIdx);
    }
  };

  // LaLiga EA Sports (20 clubes)
  const laliga = LeagueRendererMod.getStandingsZones("LALIGA EA SPORTS", 20, 1, false);
  assertNoOverlap(laliga, 20);
  assert.deepEqual(laliga.map((z) => [z.label, z.startIdx, z.endIdx]), [
    ["Campeão", 0, 0],
    ["UEFA Champions League", 1, 3],
    ["UEFA Europa League", 4, 4],
    ["UEFA Conference League", 5, 5],
    ["Zona de Rebaixamento", 17, 19],
  ]);

  // Brasileirão Série A (20 clubes)
  const br = LeagueRendererMod.getStandingsZones("Brasileirão Série A", 20, 1, false);
  assertNoOverlap(br, 20);
  assert.deepEqual(br.map((z) => [z.label, z.startIdx, z.endIdx]), [
    ["Campeão · Copa Libertadores", 0, 0],
    ["Copa Libertadores (Fase de Grupos)", 1, 3],
    ["Pré-Libertadores", 4, 5],
    ["Copa Sul-Americana", 6, 11],
    ["Zona de Rebaixamento (Série B)", 16, 19],
  ]);

  // EFL Championship (24 clubes)
  const champ = LeagueRendererMod.getStandingsZones("EFL Championship", 24, 1, false);
  assertNoOverlap(champ, 24);
  assert.deepEqual(champ.map((z) => [z.label, z.startIdx, z.endIdx]), [
    ["Campeão · Acesso Direto", 0, 0],
    ["Acesso Direto", 1, 1],
    ["Playoffs de Acesso", 2, 5],
    ["Zona de Rebaixamento", 21, 23],
  ]);

  // Bundesliga (18 clubes)
  const bundes = LeagueRendererMod.getStandingsZones("Bundesliga", 18, 1, false);
  assertNoOverlap(bundes, 18);
  assert.deepEqual(bundes.map((z) => [z.label, z.startIdx, z.endIdx]), [
    ["Campeão", 0, 0],
    ["UEFA Champions League", 1, 3],
    ["UEFA Europa League", 4, 4],
    ["UEFA Conference League", 5, 5],
    ["Playoff de Rebaixamento", 15, 15],
    ["Zona de Rebaixamento", 16, 17],
  ]);

  // Liga Peru (6 clubes)
  const peru = LeagueRendererMod.getStandingsZones("Liga Peru", 6, 1, false);
  assertNoOverlap(peru, 6);
  assert.deepEqual(peru.map((z) => [z.label, z.startIdx, z.endIdx]), [
    ["Campeão · Copa Libertadores", 0, 0],
    ["Copa Libertadores", 1, 1],
    ["Copa Sul-Americana", 2, 2],
    ["Zona de Rebaixamento", 5, 5],
  ]);

  // Brasileirão Série B (20 clubes - G4 e Z4 sem playoffs)
  const brB = LeagueRendererMod.getStandingsZones("Brasileirão Série B", 20, 2, false);
  assertNoOverlap(brB, 20);
  assert.deepEqual(brB.map((z) => [z.label, z.startIdx, z.endIdx]), [
    ["Campeão · Acesso à Série A", 0, 0],
    ["Acesso à Série A (G-4)", 1, 3],
    ["Zona de Rebaixamento (Série C)", 16, 19],
  ]);
});

test("SquadSync API nativa: posição detalhada vem da base local; OVR/atributos/idade ficam na API (Vasco)", async () => {
  // Instância fresca do módulo: o cache de CSV dela não vaza para os demais testes.
  const FreshSquadSync = await import(squadSyncUrl + "?vasco-position-test=1");
  const prevFetch = globalThis.fetch;
  let csvFetchCalls = 0;

  const espnAthlete = (id, fullName, age, jersey, nationality, displayName) => ({
    id: String(id),
    fullName,
    age,
    jersey: String(jersey),
    citizenship: nationality,
    position: { displayName, abbreviation: displayName[0] },
    statistics: { splits: { categories: [{ name: "general", stats: [{ name: "appearances", value: 20 }] }] } },
  });
  // ESPN entrega só o setor ("Defender"); a posição detalhada é da base local.
  // OVR 99 e idades diferentes no CSV provam que só a posição é aproveitada.
  const sampleAthletes = [
    espnAthlete(1, "Léo Jardim", 31, 1, "Brazil", "Goalkeeper"),
    espnAthlete(2, "Puma Rodríguez", 29, 2, "Uruguay", "Defender"),
    espnAthlete(3, "Paulo Henrique", 30, 13, "Brazil", "Defender"),
    espnAthlete(4, "Cuiabano", 22, 6, "Brazil", "Defender"),
    espnAthlete(5, "Lucas Piton", 25, 23, "Brazil", "Defender"),
    espnAthlete(6, "Carlos Cuesta", 26, 4, "Colombia", "Defender"),
    ...Array.from({ length: 9 }, (_, idx) =>
      espnAthlete(
        idx + 7,
        `Atleta Vasco ${idx + 1}`,
        22 + (idx % 6),
        idx + 10,
        "Brazil",
        idx < 3 ? "Defender" : idx < 6 ? "Central Midfielder" : "Striker",
      ),
    ),
  ];
  const localCsvText = [
    "Name,Position,Alternative positions,OVR,Age,Nation,Team,League",
    "Léo Jardim,GK,,99,30,Brazil,Vasco da Gama,Brasileirão Série A",
    "Puma Rodríguez,RB,,99,28,Uruguay,Vasco da Gama,Brasileirão Série A",
    "Paulo Henrique,RB,,99,29,Brazil,Vasco da Gama,Brasileirão Série A",
    "Cuiabano,LB,,99,22,Brazil,Vasco da Gama,Brasileirão Série A",
    "Lucas Piton,LB,,99,24,Brazil,Vasco da Gama,Brasileirão Série A",
    "Carlos Cuesta,CB,,99,26,Colombia,Vasco da Gama,Brasileirão Série A",
  ].join("\n");

  let failApis = false;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("all_players.csv")) {
      csvFetchCalls++;
      return { ok: true, status: 200, text: async () => localCsvText, json: async () => ({}) };
    }
    if (u.includes("teamsList.json")) {
      return { ok: true, status: 200, json: async () => realTeamsList };
    }
    if (failApis) {
      return { ok: false, status: 503, json: async () => ({}) };
    }
    if (u.includes("/bra.1/teams?limit=100")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          sports: [{ leagues: [{ teams: [{ team: { id: "3454", displayName: "Vasco da Gama" } }] }] }],
        }),
      };
    }
    if (u.includes("/bra.1/teams/3454/roster")) {
      return { ok: true, status: 200, json: async () => ({ athletes: sampleAthletes }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  try {
    const resWithLeague = await FreshSquadSync.syncSquadWithAPI("Vasco da Gama", 75, {
      forceFree: true,
      league: "Brasileirão Série A",
    });
    assert.equal(resWithLeague.source, "ESPN (API Nativa)");
    assert.equal(resWithLeague.length, 15);
    assert.ok(csvFetchCalls >= 1, "base local é lida só para a posição detalhada");
    const byName = (name) => resWithLeague.find((p) => p.name === name);
    assert.equal(byName("Puma Rodríguez")?.aptitude[0], "LD");
    assert.equal(byName("Paulo Henrique")?.aptitude[0], "LD");
    assert.equal(byName("Cuiabano")?.aptitude[0], "LE");
    assert.equal(byName("Lucas Piton")?.aptitude[0], "LE");
    const cuesta = byName("Carlos Cuesta");
    assert.ok(["ZE", "ZD"].includes(cuesta?.aptitude[0]), `Cuesta zagueiro: ${cuesta?.aptitude}`);
    assert.ok(!cuesta.aptitude.includes("LD") && !cuesta.aptitude.includes("LE"));
    // OVR e idade continuam da API (não os 99/idades do CSV)
    assert.ok(byName("Puma Rodríguez").ovr < 90, `OVR da API: ${byName("Puma Rodríguez").ovr}`);
    assert.equal(byName("Puma Rodríguez").age, 29);

    // Sem passar league explicitamente -> resolve automaticamente pelo teamsList
    const resAutoLeague = await FreshSquadSync.syncSquadWithAPI("Vasco da Gama", 75, {
      forceFree: true,
    });
    assert.equal(resAutoLeague.source, "ESPN (API Nativa)");
    assert.equal(
      resAutoLeague.find((p) => p.name === "Lucas Piton")?.aptitude[0],
      "LE",
    );

    // Falha nas APIs NÃO faz fallback para a base global em ligas API-Native
    const csvCallsBeforeFailure = csvFetchCalls;
    failApis = true;
    await assert.rejects(() =>
      FreshSquadSync.syncSquadWithAPI("Vasco da Gama", 75, {
        forceFree: true,
        league: "Brasileirão Série A",
      }),
    );
    assert.equal(csvFetchCalls, csvCallsBeforeFailure);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("SquadSync: garantia de cobertura dá LD/LE/PD/PE como secundária sem trocar a principal", async () => {
  const squad = [
    { name: "Vasco - Goleiro", aptitude: ["GOL"], foot: "Destro", ovr: 82 },
    { name: "Vasco - Zagueiro Canhoto", aptitude: ["ZE"], foot: "Canhoto", ovr: 80 },
    { name: "Vasco - Zagueiro Destro", aptitude: ["ZD"], foot: "Destro", ovr: 79 },
    { name: "Vasco - Volante", aptitude: ["VOL"], foot: "Destro", ovr: 76 },
    { name: "Vasco - Centroavante Canhoto", aptitude: ["CA"], foot: "Canhoto", ovr: 85 },
    { name: "Vasco - Meia Destro", aptitude: ["MC"], foot: "Destro", ovr: 78 },
  ];
  const primariesBefore = squad.map((p) => p.aptitude[0]);
  const added = SquadSyncMod.ensureWideCoveragePlayers(squad);
  assert.deepEqual(squad.map((p) => p.aptitude[0]), primariesBefore, "posição principal não muda");
  for (const role of ["LE", "LD", "PE", "PD"]) {
    assert.ok(squad.some((p) => p.aptitude.includes(role)), `falta cobertura de ${role}`);
    assert.ok(added.some((c) => c.role === role), `sem registro de cobertura de ${role}`);
  }
  const byNameCov = (name) => squad.find((p) => p.name === name);
  assert.ok(byNameCov("Vasco - Zagueiro Canhoto").aptitude.includes("LE"));
  assert.ok(byNameCov("Vasco - Zagueiro Destro").aptitude.includes("LD"));
  assert.ok(byNameCov("Vasco - Centroavante Canhoto").aptitude.includes("PE"));
  assert.ok(byNameCov("Vasco - Meia Destro").aptitude.includes("PD"));
  assert.deepEqual(SquadSyncMod.ensureWideCoveragePlayers(squad), [], "idempotente com cobertura completa");
});

test("SquadSync: cache de clubes sincronizados usa a chave v4 (invalida elencos OVR 84 e posições antigas)", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "../script/core/squadSync.js"), "utf8");
  assert.match(src, /API_CLUB_CACHE_KEY\s*=\s*"fut_club_api_sync_v4"/);
});

test("Criação de save: league_api vem marcado e em evidência; outras opções agrupadas e funcionais", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
  const radioTag = (value) => html.match(new RegExp(`<input[^>]*value="${value}"[^>]*>`))?.[0] || "";
  assert.match(radioTag("league_api"), /\bchecked\b/, "league_api pré-selecionada");
  assert.doesNotMatch(radioTag("default"), /\bchecked\b/, "Base Padrão não vem marcada");
  assert.match(html, /Recomendado/);
  assert.match(html, /Outras opções de dados/);
  assert.match(html, /id="setupGlobalPatchInput"/, "input do patch continua acessível");
  assert.match(html, /id="setupGlobalPatchLabel"/);
  for (const value of ["default", "global_csv", "custom_patch"]) {
    assert.match(radioTag(value), /name="setupSquadSyncMode"/, `${value} continua no grupo`);
  }
  const css = fs.readFileSync(path.resolve(__dirname, "../css/components.css"), "utf8");
  assert.match(css, /\.sync-mode-radio/, "radios focáveis por teclado");
  assert.match(css, /:focus-visible/, "foco visível no grupo de radios");
  const teamsSrc = fs.readFileSync(path.resolve(__dirname, "../script/ui/teams.js"), "utf8");
  assert.match(teamsSrc, /patchInput\.click\(\)/, "selecionar patch abre o seletor de arquivo");
});

test("SquadSync Zero-CSV: buildGlobalSquadsFromDataset ignora ligas não-FIFA e preenche apenas clubes da base EA FC", async () => {
  const prevFetch = globalThis.fetch;

  const vascoMeta = realTeamsList.find(
    (t) => t.name === "Vasco da Gama" && t.league === "Brasileirão Série A",
  );
  const fortMeta = realTeamsList.find(
    (t) => t.name === "Fortaleza" && t.league === "Brasileirão Série B",
  );
  const livMeta = realTeamsList.find(
    (t) => t.name === "Liverpool" && t.league === "Premier League",
  );
  assert.ok(vascoMeta && fortMeta && livMeta);

  const makeCsvTeamRows = (teamName, leagueName, baseOvr) => {
    const rows = [`${teamName} GK,GK,28,Brazil,${baseOvr},${teamName},${leagueName}`];
    for (let i = 1; i <= 15; i++) {
      rows.push(`${teamName} Player ${i},CM,24,Brazil,${baseOvr - 1},${teamName},${leagueName}`);
    }
    return rows;
  };

  const mockCsv = [
    "Name,Position,Age,Nation,OVR,Team,League",
    ...makeCsvTeamRows(vascoMeta.name, vascoMeta.league, 75),
    ...makeCsvTeamRows(fortMeta.name, fortMeta.league, 72),
    ...makeCsvTeamRows(livMeta.name, livMeta.league, 85),
  ].join("\n");

  globalThis.fetch = async (url) => {
    if (String(url).includes("all_players.csv")) {
      return { ok: true, status: 200, text: async () => mockCsv };
    }
    return prevFetch(url);
  };

  try {
    const res = await SquadSyncMod.buildGlobalSquadsFromDataset(
      [vascoMeta, fortMeta, livMeta],
      null,
      "",
    );
    assert.ok(res.customSquads[livMeta.file], "Clube da Premier League deve vir da base EA FC");
    assert.equal(res.customSquads[livMeta.file].source, "Base Global EA FC");
    assert.equal(res.customSquads[vascoMeta.file], undefined);
    assert.equal(res.customSquads[fortMeta.file], undefined);
    assert.equal(res.updatedCount, 1);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("Escudos Brasil + Copa: todos os 40 clubes brasileiros (Série A + Série B) e Copa do Brasil têm escudo instantâneo", () => {
  const brazilClubs = realTeamsList.filter(
    (t) =>
      t.league === "Brasileirão Série A" || t.league === "Brasileirão Série B",
  );
  assert.equal(brazilClubs.length, 40, "Devem existir exatamente 40 clubes brasileiros (20 A + 20 B)");

  const missing = brazilClubs
    .filter((club) => !TeamBadgeMapMod.getInstantTeamBadgeUrl(club.name))
    .map((club) => `${club.name} (${club.league})`);

  assert.deepEqual(
    missing,
    [],
    `Clubes brasileiros sem escudo instantâneo: ${missing.join(", ")}`,
  );

  // Logo claro (variante "dark" da ESPN) primeiro: logos escuros sumiam no tema escuro
  assert.equal(
    LeagueCatalogMod.getInstantLeagueBadgeUrl("Copa do Brasil"),
    "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/528.png",
  );
  assert.equal(
    LeagueCatalogMod.getInstantLeagueBadgeUrl("Premier League"),
    "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/23.png",
  );
  assert.deepEqual(
    LeagueCatalogMod.getLeagueBadgeFallbackUrls("Copa do Brasil"),
    [
      "https://a.espncdn.com/i/leaguelogos/soccer/500-dark/528.png",
      "https://a.espncdn.com/i/leaguelogos/soccer/500/528.png",
      "https://media.api-sports.io/football/leagues/73.png",
    ],
  );

  // Os 13 clubes grandes listados no bug devem resolver primeiro via ESPN CDN + ter fallback API-Sports
  const brGiants = [
    "Flamengo",
    "Palmeiras",
    "Botafogo",
    "Internacional",
    "Bahia",
    "Corinthians",
    "Cruzeiro",
    "Fluminense",
    "São Paulo",
    "Grêmio",
    "Santos",
    "Vasco da Gama",
    "Athletico-PR",
  ];
  for (const club of brGiants) {
    const primary = TeamBadgeMapMod.getInstantTeamBadgeUrl(club);
    const fallbacks = TeamBadgeMapMod.getTeamBadgeFallbackUrls(club);
    assert.ok(primary && primary.includes("a.espncdn.com"), `${club} deve priorizar ESPN CDN`);
    assert.ok(fallbacks.length >= 2, `${club} deve possuir fallback secundário (${fallbacks.length})`);
  }

  // Fallback com iniciais deve ficar visível por padrão (display: flex) e <img> oculto até naturalWidth > 1
  const teamHtml = UiGraphicsMod.getTeamLogoHTML("Flamengo");
  assert.ok(teamHtml.includes('class="team-badge-fallback"') && teamHtml.includes("display: flex"));
  assert.ok(teamHtml.includes('class="team-badge-img"') && teamHtml.includes("display: none"));

  const compHtml = UiGraphicsMod.getCompetitionLogoHTML("Brasileirão Série A");
  assert.ok(compHtml.includes('class="league-logo-fallback"') && compHtml.includes("display: flex"));
  assert.ok(compHtml.includes('class="league-logo-img"') && compHtml.includes("display: none"));
});

test("Notas & i18n PT-BR: fonte única de nota pós-jogo e localização completa de estilos/nacionalidades", () => {
  const note = MatchPostGameMod.computeFinalPlayerRating(9.5, {
    isWin: true,
    isDraw: false,
    isDefOrGK: false,
    awayScore: 1,
  });
  assert.equal(note, 9.8);

  const defCleanSheet = MatchPostGameMod.computeFinalPlayerRating(7.0, {
    isWin: true,
    isDraw: false,
    isDefOrGK: true,
    awayScore: 0,
  });
  assert.equal(defCleanSheet, 7.9);

  assert.equal(I18nMod.formatTacticalStylePt("possession"), "Posse de Bola");
  assert.equal(I18nMod.formatTacticalStylePt("contra ataque"), "Contra-Ataque");
  assert.equal(I18nMod.formatNationalityPt("Brazil"), "Brasil");
  assert.equal(I18nMod.formatNationalityPt("England"), "Inglaterra");
  assert.equal(I18nMod.formatNationalityPt("Côte d'Ivoire"), "Costa do Marfim");
  assert.equal(I18nMod.formatPlaystylePt("Rapid+"), "Velocista+");
  assert.equal(I18nMod.formatPlaystylePt("Incisive Pass"), "Passe em Profundidade");
  assert.equal(
    I18nMod.formatPlayerPlaystylesPt({ playstyles: ["Technical", "Finesse Shot+"] }),
    "Técnico, Chute Colocado+",
  );
});

test("Liga Data Sync: repairNationalCupIfNeeded alinha data 2024 de rodada 1 com Temporada 2026", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();

  const vascoMeta = realTeamsList.find(
    (t) => t.name === "Vasco da Gama" && t.league === "Brasileirão Série A",
  );
  assert.ok(vascoMeta);

  const slotId = await StorageMod.createSlot(
    "Sync2026",
    vascoMeta.file,
    vascoMeta.name,
  );
  await StorageMod.setActiveSlot(slotId);
  await StorageMod.setCurrentTeamFile(vascoMeta.file);
  await StorageMod.saveCoachInfo({
    name: "Treinador Teste",
    teamFile: vascoMeta.file,
    teamName: vascoMeta.name,
    currentDate: "2024-01-01",
    calendarType: "br",
    budget: 50000000,
  });

  const brTeams = realTeamsList
    .filter(
      (t) =>
        t.league === "Brasileirão Série A" ||
        t.league === "Brasileirão Série B",
    )
    .slice(0, 32)
    .map((t) => ({ id: t.file, name: t.name, ovr: t.ovr || 75 }));

  const leagueData = {
    type: "br",
    startMonth: 0,
    baseYear: 2026,
    seasonName: "2026",
    currentRound: 1,
    divisions: [
      {
        level: 1,
        name: "Brasileirão Série A",
        table: [{ id: vascoMeta.file, name: vascoMeta.name, isUser: true, ovr: 78 }],
        rounds: [],
      },
      {
        level: 2,
        name: "Brasileirão Série B",
        table: [],
        rounds: [],
      },
    ],
    cup: {
      name: "Copa do Brasil",
      currentPhaseIndex: 0,
      finished: false,
      teams: brTeams,
      phases: [[{ home: vascoMeta.file, away: brTeams[1].id, played: false }]],
      phaseNames: ["16 avos (Ida)"],
    },
  };
  await StorageMod.saveLeagueData(leagueData);

  const repaired = await LeagueCoreMod.repairNationalCupIfNeeded(leagueData);
  assert.equal(repaired, true);

  const updatedCoach = await StorageMod.getCoachInfo();
  assert.equal(updatedCoach.currentDate, "2026-01-01");
});

test("Liga: generateFixtures alterna o mando (sem sequências longas em casa ou fora)", () => {
  for (const n of [20, 19, 10]) {
    const teams = Array.from({ length: n }, (_, i) => ({ id: `t${i}` }));
    const rounds = LeagueCoreMod.generateFixtures(teams);
    assert.equal(rounds.length, (n % 2 === 0 ? n - 1 : n) * 2);

    const pairs = new Map();
    rounds.flat().forEach((m) => {
      const key = `${m.home}>${m.away}`;
      pairs.set(key, (pairs.get(key) || 0) + 1);
    });
    assert.ok([...pairs.values()].every((v) => v === 1), "cada mando de confronto aparece 1 vez");

    for (const t of teams) {
      const seq = rounds
        .map((r) => r.find((m) => m.home === t.id || m.away === t.id))
        .filter(Boolean)
        .map((m) => (m.home === t.id ? "H" : "A"))
        .join("");
      const longest = Math.max(...seq.match(/H+|A+/g).map((s) => s.length));
      assert.ok(longest <= 3, `${t.id} com ${longest} jogos seguidos com o mesmo mando (${seq})`);
    }
  }
});

test("League: simulateCurrentRound avança o relógio no fixture do usuário e fecha mês uma vez", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();

  const teams = realTeamsList.filter((t) => t.league === "Brasileirão Série A").slice(0, 4);
  const user = teams[0];
  assert.equal(teams.length, 4, "precisa de quatro clubes reais para os fixtures");
  const slotId = await StorageMod.createSlot("Avanço de rodada", user.file, user.name);
  await StorageMod.setActiveSlot(slotId);
  await StorageMod.setCurrentTeamFile(user.file);

  const coach = {
    name: "Treinador Teste",
    teamName: user.name,
    teamFile: user.file,
    currentDate: "2026-01-28",
    calendarType: "br",
    weekDayOffset: 0,
    budget: 50_000_000,
    transferBudget: 25_000_000,
    contractExpiryRule: 1,
  };
  await StorageMod.saveCoachInfo(coach);

  const table = teams.map((team, i) => ({
    id: team.file,
    name: team.name,
    ovr: team.ovr || 75,
    isUser: team.file === user.file,
    pts: 0,
    p: 0,
    w: 0,
    d: 0,
    l: 0,
    gf: 0,
    ga: 0,
    gd: 0,
  }));
  const rounds = [
    [
      { home: teams[0].file, away: teams[1].file, played: false },
      { home: teams[2].file, away: teams[3].file, played: false },
    ],
    [
      { home: teams[0].file, away: teams[2].file, played: false },
      { home: teams[1].file, away: teams[3].file, played: false },
    ],
    [
      { home: teams[0].file, away: teams[3].file, played: false },
      { home: teams[1].file, away: teams[2].file, played: false },
    ],
  ];
  await StorageMod.saveLeagueData({
    type: "br",
    startMonth: 0,
    baseYear: 2026,
    currentRound: 1,
    divisions: [{ level: 1, name: "Brasileirão Série A", table, rounds }],
  });

  const AppCore = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appCore.js")).href
  );
  const Cal = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/fifaCalendar.js")).href
  );
  const AppUtils = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appUtils.js")).href
  );
  const Rng = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/rng.js")).href
  );
  const DayClock = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/dayClock.js")).href
  );
  const previousSquad = [...AppCore.squad];
  AppCore.squad.splice(0, AppCore.squad.length, ...Array.from({ length: 14 }, (_, i) => ({
    id: `round-regression-${i}`,
    name: `Atleta ${i}`,
    status: i < 11 ? "titular" : "reserva",
    matchStatus: i === 10 ? "injury" : i === 13 ? "red" : "normal",
    aptitude: i === 0 ? ["GOL"] : i === 10 || i === 11 ? ["MC"] : ["CA"],
    baseOvr: 75,
    ovr: 75,
    contractMonths: 24,
  })));
  await StorageMod.saveSquad(AppCore.squad);
  Rng.setCareerSeed(42);

  const assertScheduleMatchesClock = async () => {
    const ld = await StorageMod.getLeagueData();
    const currentCoach = await StorageMod.getCoachInfo();
    const schedule = LeagueCoreMod.buildUserSeasonSchedule(ld, user.file, currentCoach);
    for (let i = 1; i < schedule.length; i++) {
      assert.ok(
        schedule[i - 1].dateISO < schedule[i].dateISO,
        `${schedule[i - 1].dateISO} não antecede ${schedule[i].dateISO}`,
      );
    }
    const next = LeagueCoreMod.getNextUserFixture(ld, user.file, currentCoach);
    assert.ok(next, "fixture seguinte não encontrado");
    assert.equal(next.dateISO, currentCoach.currentDate);
  };

  try {
    const initialCoach = await StorageMod.getCoachInfo();
    const normalStepDays = Cal.advanceAfterMatch(initialCoach, "league").days;
    assert.equal(normalStepDays, 7);
    const initialNext = LeagueCoreMod.getNextUserFixture(
      await StorageMod.getLeagueData(),
      user.file,
      initialCoach,
    );
    assert.equal(initialNext.dateISO, initialCoach.currentDate);

    const preSimulationLeague = JSON.parse(
      JSON.stringify(await StorageMod.getLeagueData()),
    );
    const preSimulationCoach = JSON.parse(
      JSON.stringify(await StorageMod.getCoachInfo()),
    );
    const preSimulationSquad = JSON.parse(JSON.stringify(AppCore.squad));
    const preSimulationInbox = JSON.parse(
      JSON.stringify(await StorageMod.getInbox()),
    );
    await LeagueCoreMod.simulateCurrentRound(true);
    let updatedLeague = await StorageMod.getLeagueData();
    assert.equal(
      updatedLeague.divisions[0].rounds[0].find(
        (match) => match.home === user.file || match.away === user.file,
      ).played,
      true,
      "o fixture do usuário deve ser simulado ao avançar a rodada",
    );
    const userTableEntry = updatedLeague.divisions[0].table.find(
      (team) => team.id === user.file,
    );
    const userMatch = updatedLeague.divisions[0].rounds[0].find(
      (match) => match.home === user.file || match.away === user.file,
    );
    assert.deepEqual(
      [userMatch.homeScore, userMatch.awayScore],
      [2, 0],
      "a semente fixa deve cobrir gols e clean sheet sem depender de placar aleatório",
    );
    assert.equal(
      AppCore.squad.reduce((total, player) => total + (player.goals || 0), 0),
      userTableEntry.gf,
      "gols dos jogadores da squad devem acompanhar o GF acumulado da tabela",
    );
    assert.ok(
      AppCore.squad.some((player) => player.matchesPlayed > 0 && player.avgRating > 0),
      "a simulação deve registrar notas e partidas dos jogadores sorteados",
    );
    const eligibleIds = new Set(
      AppCore.squad
        .filter((player) => player.status === "titular" && player.id !== "round-regression-10")
        .map((player) => player.id)
        .concat("round-regression-11"),
    );
    assert.equal(
      AppCore.squad.find((player) => player.id === "round-regression-0").cleanSheets,
      1,
      "o goleiro titular que atuou deve receber clean sheet",
    );
    assert.ok(
      AppCore.squad
        .filter((player) => !eligibleIds.has(player.id))
        .every(
          (player) =>
            !player.goals &&
            !player.assists &&
            !player.matchesPlayed &&
            !player.cleanSheets,
        ),
      "reservas não utilizados e jogadores indisponíveis não recebem estatísticas",
    );

    const firstSimulation = {
      score: [userMatch.homeScore, userMatch.awayScore],
      playerStats: AppCore.squad.map((player) => ({
        id: player.id,
        goals: player.goals || 0,
        assists: player.assists || 0,
        matchesPlayed: player.matchesPlayed || 0,
        avgRating: player.avgRating || 0,
        cleanSheets: player.cleanSheets || 0,
      })),
    };
    await StorageMod.saveLeagueData(preSimulationLeague);
    await StorageMod.saveCoachInfo(preSimulationCoach);
    await StorageMod.saveInbox(preSimulationInbox);
    AppCore.squad.splice(
      0,
      AppCore.squad.length,
      ...preSimulationSquad,
    );
    await StorageMod.saveSquad(AppCore.squad);
    Rng.setCareerSeed(42);
    await LeagueCoreMod.simulateCurrentRound(true);
    updatedLeague = await StorageMod.getLeagueData();
    const repeatedUserMatch = updatedLeague.divisions[0].rounds[0].find(
      (match) => match.home === user.file || match.away === user.file,
    );
    assert.deepEqual(
      {
        score: [repeatedUserMatch.homeScore, repeatedUserMatch.awayScore],
        playerStats: AppCore.squad.map((player) => ({
          id: player.id,
          goals: player.goals || 0,
          assists: player.assists || 0,
          matchesPlayed: player.matchesPlayed || 0,
          avgRating: player.avgRating || 0,
          cleanSheets: player.cleanSheets || 0,
        })),
      },
      firstSimulation,
      "a mesma semente deve repetir placar e atribuição individual",
    );
    let updatedCoach = await StorageMod.getCoachInfo();
    // Tempo dia a dia: hoje é o dia seguinte ao jogo; o próximo fica em matchDate.
    assert.deepEqual([updatedCoach.currentDate, updatedCoach.matchDate], ["2026-01-29", "2026-02-04"]);
    await DayClock.catchUpToMatchDay();
    updatedCoach = await StorageMod.getCoachInfo();
    assert.equal(updatedCoach.currentDate, "2026-02-04");
    await LeagueRendererMod.renderLeagueData();
    assert.equal(
      mockDom.byId.get("dashGameDate").innerText,
      AppUtils.formatGameDate(updatedCoach.currentDate),
      "o cabeçalho deve refletir a nova data após renderizar a Liga",
    );
    await assertScheduleMatchesClock();

    let monthly = updatedCoach.transactions.filter(
      (transaction) => transaction.desc === "Patrocínio Máster & Direitos de TV (mensal)",
    );
    assert.equal(monthly.length, 1, "primeira virada de mês deve aplicar uma receita mensal");
    assert.equal(AppCore.squad[0].contractMonths, 23, "contrato deve reduzir um mês");

    await LeagueCoreMod.simulateCurrentRound(true);
    updatedLeague = await StorageMod.getLeagueData();
    assert.equal(
      updatedLeague.divisions[0].rounds[1].find(
        (match) => match.home === user.file || match.away === user.file,
      ).played,
      true,
      "o fixture do usuário da rodada seguinte também deve ser simulado",
    );
    await DayClock.catchUpToMatchDay();
    updatedCoach = await StorageMod.getCoachInfo();
    assert.equal(updatedCoach.currentDate, "2026-02-11");
    await assertScheduleMatchesClock();
    monthly = updatedCoach.transactions.filter(
      (transaction) => transaction.desc === "Patrocínio Máster & Direitos de TV (mensal)",
    );
    assert.equal(monthly.length, 1, "a rodada seguinte no mesmo mês não deve repetir a receita");
    assert.equal(
      updatedCoach.transactions.filter((transaction) => transaction.desc.startsWith("Folha salarial mensal")).length,
      1,
      "a folha mensal deve ser lançada uma única vez",
    );
    assert.equal(AppCore.squad[0].contractMonths, 23, "contrato não deve reduzir novamente no mesmo mês");
    assert.equal(
      (await StorageMod.getInbox()).filter((message) => message.id?.startsWith("finance-monthly-")).length,
      1,
      "deve haver um único fechamento mensal na inbox",
    );
  } finally {
    AppCore.squad.splice(0, AppCore.squad.length, ...previousSquad);
    Rng.setCareerSeed(null);
  }
});

test("Modal: OK e Escape fecham o alerta e a fila mostra um overlay por vez", async () => {
  mockDom.setModalAutoDismiss(false);
  const modal = mockDom.byId.get("customModal");
  const message = mockDom.byId.get("customModalMessage");
  const okButton = mockDom.byId.get("customModalOk");
  const waitForOpen = async () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (modal.classList.contains("show")) return;
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.fail("modal não foi aberto");
  };

  try {
    const firstModal = UiModalMod.showCustomModal("Primeiro aviso", "alert");
    await waitForOpen();
    assert.equal(modal.getAttribute("aria-hidden"), "false");
    assert.equal(message.innerHTML, "Primeiro aviso");

    const secondModal = UiModalMod.showCustomModal("Segundo aviso", "alert");
    await Promise.resolve();
    assert.equal(message.innerHTML, "Primeiro aviso", "o segundo aviso deve aguardar o primeiro");
    okButton.onclick();
    assert.equal(await firstModal, true);
    await waitForOpen();
    assert.equal(message.innerHTML, "Segundo aviso");

    mockDom.mockDocument.dispatchEvent({
      type: "keydown",
      key: "Escape",
      preventDefault() {},
    });
    assert.equal(await secondModal, true);
    assert.equal(modal.classList.contains("show"), false);
    assert.equal(modal.getAttribute("aria-hidden"), "true");
  } finally {
    mockDom.setModalAutoDismiss(true);
  }
});

test("League: espera o render e fechar o aviso antes de liberar novo avanço", async () => {
  mockDom.setModalAutoDismiss(false);
  mockIdb.setFail(false);
  await StorageMod.clearAll();

  const teams = realTeamsList.filter((t) => t.league === "Brasileirão Série A").slice(0, 4);
  const user = teams[0];
  const table = teams.map((team) => ({
    id: team.file,
    name: team.name,
    ovr: team.ovr || 75,
    isUser: team.file === user.file,
    pts: 0,
    p: 0,
    w: 0,
    d: 0,
    l: 0,
    gf: 0,
    ga: 0,
    gd: 0,
  }));
  const rounds = [
    [
      { home: user.file, away: teams[1].file, played: true, homeScore: 0, awayScore: 0 },
      { home: teams[2].file, away: teams[3].file, played: false },
    ],
    [
      { home: user.file, away: teams[2].file, played: true, homeScore: 0, awayScore: 0 },
      { home: teams[1].file, away: teams[3].file, played: false },
    ],
    [
      { home: user.file, away: teams[3].file, played: true, homeScore: 0, awayScore: 0 },
      { home: teams[1].file, away: teams[2].file, played: false },
    ],
    [
      { home: user.file, away: teams[1].file, played: true, homeScore: 0, awayScore: 0 },
      { home: teams[2].file, away: teams[3].file, played: false },
    ],
  ];
  await StorageMod.saveLeagueData({
    type: "br",
    startMonth: 0,
    baseYear: 2026,
    currentRound: 1,
    divisions: [{ level: 1, name: "Brasileirão Série A", table, rounds }],
  });

  try {
    LeagueEventsMod.initLeagueEvents();
    const advanceButton = mockDom.byId.get("simRoundBtn");
    const modal = mockDom.byId.get("customModal");
    const waitForOpen = async () => {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (modal.classList.contains("show")) return;
        await new Promise((resolve) => setImmediate(resolve));
      }
      assert.fail("avançar a rodada não abriu o aviso");
    };

    for (let round = 1; round <= 3; round++) {
      const advance = advanceButton.onclick();
      await waitForOpen();
      assert.equal(advanceButton.disabled, true, "o botão fica bloqueado enquanto o aviso está aberto");
      assert.equal(
        mockDom.byId.get("leagueCurrentRound").innerText,
        round + 1,
        "a Liga deve ser renderizada antes de apresentar o aviso",
      );

      await advanceButton.onclick();
      assert.equal(
        (await StorageMod.getLeagueData()).currentRound,
        round + 1,
        "cliques adicionais não avançam nem enfileiram outro aviso",
      );

      if (round % 2 === 1) {
        mockDom.mockDocument.dispatchEvent({
          type: "keydown",
          key: "Escape",
          preventDefault() {},
        });
      } else {
        mockDom.byId.get("customModalOk").onclick();
      }
      await advance;
      assert.equal(modal.classList.contains("show"), false);
      assert.equal(advanceButton.disabled, false);
    }
  } finally {
    mockDom.setModalAutoDismiss(true);
  }
});

test("Finanças: patrocínio usa o OVR base, sem pular de faixa pela forma", async () => {
  const Fin = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/financeEngine.js")).href
  );
  const squad = Array.from({ length: 11 }, (_, i) => ({ id: i, baseOvr: 79, ovr: 82, rating: 82 }));
  assert.equal(Fin.calculateClubAverageOvr(squad), 79);
  assert.equal(
    Fin.calculateMonthlySponsorAndTV(Fin.calculateClubAverageOvr(squad)),
    Fin.calculateMonthlySponsorAndTV(79),
  );
});

test("Libertadores: sorteio por potes não junta clubes do mesmo país no grupo", () => {
  const countries = ["brasil", "brasil", "brasil", "brasil", "brasil", "brasil", "brasil", "brasil",
    "argentina", "argentina", "argentina", "argentina", "argentina", "argentina",
    "colombia", "colombia", "colombia", "chile", "chile", "chile", "uruguai", "uruguai", "uruguai",
    "equador", "equador", "equador", "paraguai", "paraguai", "peru", "peru", "bolivia", "venezuela"];
  const teams = countries.map((c, i) => ({ id: `c${i}`, ovr: 85 - i, country: c }));
  for (let run = 0; run < 30; run++) {
    const groups = LeagueCoreMod.drawContinentalGroups(teams, 8, (t) => t.country);
    assert.equal(groups.length, 8);
    assert.equal(groups.flat().length, 32);
    groups.forEach((g) => {
      assert.equal(g.length, 4);
      const cs = g.map((t) => t.country);
      assert.equal(new Set(cs).size, 4, `grupo com país repetido: ${cs.join(", ")}`);
    });
    // Potes: os 8 mais fortes ficam um em cada grupo
    groups.forEach((g) => assert.equal(g.filter((t) => t.ovr > 85 - 8).length, 1));
  }
});

test("Calendário: Copa/continental no meio de semana e a temporada brasileira termina dentro do ano", async () => {
  const Cal = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/fifaCalendar.js")).href
  );
  const { parseGameDate, toGameDateStr } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appUtils.js")).href
  );
  const coach = { currentDate: "2026-01-01", calendarType: "br", weekDayOffset: 0 };
  const step = (days) => {
    const d = parseGameDate(coach.currentDate);
    d.setDate(d.getDate() + days);
    coach.currentDate = toGameDateStr(d);
  };

  // Liga fecha a semana; jogo de meio de semana não "come" uma semana inteira
  assert.deepEqual(Cal.advanceAfterMatch(coach, "cup"), { days: 3, newWeek: false });
  assert.deepEqual(Cal.advanceAfterMatch(coach, "league"), { days: 4, newWeek: true });
  assert.equal(coach.weekDayOffset, 0);
  coach.weekDayOffset = 0;

  // Temporada brasileira típica: 38 rodadas, 10 jogos de Copa, 13 continentais
  let midweekLeft = 23;
  let fifaWindows = 0;
  for (let round = 0; round < 38; round++) {
    const ev = Cal.getFIFAEvent(coach.currentDate, "br");
    if (ev) {
      step(Cal.advanceAfterFIFAWindow(coach, ev.type === "tournament"));
      fifaWindows++;
    }
    if (midweekLeft > 0 && round % 2 === 1) {
      step(Cal.advanceAfterMatch(coach, round % 4 === 1 ? "cup" : "continental").days);
      midweekLeft--;
    }
    step(Cal.advanceAfterMatch(coach, "league").days);
  }
  while (midweekLeft-- > 0) step(Cal.advanceAfterMatch(coach, "cup").days);
  assert.ok(fifaWindows >= 4, `Datas FIFA encontradas: ${fifaWindows}`);
  assert.ok(coach.currentDate.startsWith("2026-"), `temporada terminou em ${coach.currentDate}`);

  assert.equal(Cal.getSeasonStartDate(2027, "br"), "2027-01-01");
  assert.equal(Cal.getSeasonStartDate(2026, "eu"), "2026-07-01");
});

test("Calendário fonte única: datas não colidem, um só próximo jogo e ele cai na data interna da carreira", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  const vasco = realTeamsList.find(
    (t) => t.name.toLowerCase().includes("vasco") && t.league === "Brasileirão Série A",
  );
  await StorageMod.createSlot("Calendario", vasco.file, vasco.name);
  await StorageMod.setCurrentTeamFile(vasco.file);
  await LeagueCoreMod.autoInitLeague();
  const ld = await StorageMod.getLeagueData();
  const Cal = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/fifaCalendar.js")).href
  );
  const { parseGameDate, toGameDateStr } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appUtils.js")).href
  );
  const coach = { currentDate: "2026-01-01", weekDayOffset: 0, calendarType: "br" };

  const schedule = LeagueCoreMod.buildUserSeasonSchedule(ld, vasco.file, coach);
  assert.ok(schedule.length >= 38, `jogos do usuário: ${schedule.length}`);
  const dates = schedule.map((s) => s.dateISO);
  assert.equal(new Set(dates).size, dates.length, "dois jogos do usuário na mesma data");
  assert.ok(dates.every((d) => d.startsWith("2026-")), "temporada brasileira fora do ano");

  // Avança jogo a jogo como o simulador: o próximo jogo é sempre um só e
  // sempre na data interna do treinador (Painel = Liga = simulador).
  for (let step = 0; step < 6; step++) {
    const next = LeagueCoreMod.getNextUserFixture(ld, vasco.file, coach);
    assert.ok(next && next.isCurrentActive, `passo ${step}: sem próximo jogo ativo`);
    assert.equal(next.dateISO, coach.currentDate, `passo ${step} (${next.key})`);
    const nextFlags = LeagueCoreMod.buildUserSeasonSchedule(ld, vasco.file, coach).filter(
      (s) => s.key === next.key,
    );
    assert.equal(nextFlags.length, 1);

    next.match.played = true;
    if (next.type === "league") ld.currentRound += 1;
    else if (next.type === "cup") ld.cup.currentPhaseIndex += 1;
    else ld.continentalCup.currentPhaseIndex += 1;
    const d = parseGameDate(coach.currentDate);
    for (let g = 0; g < 12; g++) {
      const ev = Cal.getFIFAEvent(toGameDateStr(d), "br");
      if (!ev) break;
      d.setDate(d.getDate() + Cal.advanceAfterFIFAWindow(coach, ev.type === "tournament"));
    }
    d.setDate(d.getDate() + Cal.advanceAfterMatch(coach, next.type).days);
    coach.currentDate = toGameDateStr(d);
  }

  // Painel/inbox e simulador não podem voltar a calcular datas por conta própria
  const renderSrc = fs.readFileSync(path.resolve(__dirname, "../script/ui/render.js"), "utf8");
  const simSrc = fs.readFileSync(path.resolve(__dirname, "../script/simulation/simCore.js"), "utf8");
  for (const src of [renderSrc, simSrc]) {
    assert.ok(src.includes("getNextUserFixture("));
    assert.ok(!/getMatchDate\(/.test(src), "cálculo de data paralelo ao leagueCore");
  }
});

test("Data interna: inbox usa a data da carreira, nunca o relógio do sistema", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  await StorageMod.createSlot("DataInterna", "vasco.json", "Vasco");
  await StorageMod.saveCoachInfo({ teamName: "Vasco", currentDate: "2031-03-15" });

  const { formatInboxGameDate } = await import(storageUrl);
  assert.equal(formatInboxGameDate("2026-01-08"), "08/01/2026");
  assert.equal(formatInboxGameDate("08/01/2026"), "08/01/2026");
  assert.equal(formatInboxGameDate(""), "");

  await StorageMod.appendInboxMessage({ id: "sem-data", title: "X", desc: "Y" });
  await StorageMod.appendInboxMessage({ id: "iso", title: "X", desc: "Y", savedDate: "2031-04-02" });
  const inbox = await StorageMod.getInbox();
  assert.equal(inbox.find((m) => m.id === "sem-data").savedDate, "15/03/2031");
  assert.equal(inbox.find((m) => m.id === "iso").savedDate, "02/04/2031");

  const renderSrc = fs.readFileSync(path.resolve(__dirname, "../script/ui/render.js"), "utf8");
  assert.ok(
    !/new Date\(\w+\.timestamp\)\.toLocaleDateString/.test(renderSrc),
    "inbox voltou a exibir a data real do timestamp",
  );
});

test("OVR: um jogo não infla o OVR exibido (máx. +1) e nunca altera o baseOvr", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  await StorageMod.createSlot("OvrTest", "vasco.json", "Vasco");
  const AppCore = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appCore.js")).href
  );
  const player = {
    id: "ovr-1",
    name: "Craque Teste",
    baseOvr: 80,
    ovr: 80,
    rating: 80,
    form: 0,
    aptitude: ["MC"],
    fitness: 100,
    matchStatus: "normal",
  };
  AppCore.squad.length = 0;
  AppCore.squad.push(player);

  const play = (rating) =>
    AppCore.applyMatchResults({ "ovr-1": rating }, [], [], [], [], [], { "ovr-1": 70 }, "friendly", 0);

  await play(9.5);
  assert.equal(player.baseOvr, 80);
  assert.ok(player.ovr - 80 <= 1, `após 1 jogo: OVR ${player.ovr}`);

  await play(9.5);
  assert.equal(player.baseOvr, 80);
  assert.ok(player.ovr - 80 <= 2, `após 2 jogos: OVR ${player.ovr}`);

  // Sincronizar várias vezes não compõe o bônus de forma
  AppCore.syncPlayerOvrFromForm(player);
  AppCore.syncPlayerOvrFromForm(player);
  assert.equal(player.baseOvr, 80);
  assert.ok(player.ovr <= 82);
  AppCore.squad.length = 0;
});

test("Calendário fonte única: âncora no relógio mesmo com ano-base divergente (MLS) e rodadas simuladas pela IA", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  const atl = realTeamsList.find((t) => t.file === "atlantaunited.json");
  assert.ok(atl, "Atlanta United precisa existir em data/teamsList.json");
  await StorageMod.createSlot("MLS", atl.file, atl.name);
  await StorageMod.setCurrentTeamFile(atl.file);
  await LeagueCoreMod.autoInitLeague();
  const ld = await StorageMod.getLeagueData();

  // Carreira nova fora de Europa/Brasil começa em 2025-07-01 ("eu"), mas a
  // liga tem ano-base 2026: o próximo jogo tem de cair na data do relógio.
  const coach = { currentDate: "2025-07-01", weekDayOffset: 0, calendarType: "eu" };
  let next = LeagueCoreMod.getNextUserFixture(ld, atl.file, coach);
  assert.equal(next.dateISO, coach.currentDate);
  let schedule = LeagueCoreMod.buildUserSeasonSchedule(ld, atl.file, coach);
  assert.ok(schedule.every((s) => s.dateISO >= coach.currentDate), "jogo pendente antes do relógio");
  assert.equal(new Set(schedule.map((s) => s.dateISO)).size, schedule.length);

  // IA simula 3 rodadas do usuário sem mexer no relógio: o próximo jogo
  // continua na data interna e os disputados ficam antes dela.
  const userDiv = ld.divisions.find((d) => d.table.some((t) => t.isUser)) || ld.divisions[0];
  for (let r = 0; r < 3; r++) {
    const m = userDiv.rounds[r].find((x) => x.home === atl.file || x.away === atl.file);
    if (m) m.played = true;
  }
  ld.currentRound = 4;
  next = LeagueCoreMod.getNextUserFixture(ld, atl.file, coach);
  assert.equal(next.dateISO, coach.currentDate, `próximo (${next.key}) fora do relógio`);
  schedule = LeagueCoreMod.buildUserSeasonSchedule(ld, atl.file, coach);
  schedule.filter((s) => s.played).forEach((s) => assert.ok(s.dateISO < coach.currentDate, s.key));
  assert.equal(new Set(schedule.map((s) => s.dateISO)).size, schedule.length);
});

test("Médios: narrador não repete frase seguida sem mudar o RNG, desempate alfabético e bandeira com nome do país", async () => {
  const { createRNG } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/rng.js")).href
  );
  const { pickNoRepeat } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/match/narrator.js")).href
  );
  const phrases = ["a", "b", "c"];
  const run = (seed) => {
    const rng = createRNG(seed);
    const out = [];
    for (let i = 0; i < 300; i++) out.push(pickNoRepeat(rng, phrases, "k"));
    return { out, after: rng.next() };
  };
  const r1 = run(1234);
  const r2 = run(1234);
  assert.deepEqual(r1.out, r2.out, "mesma semente deve gerar a mesma narração");
  for (let i = 1; i < r1.out.length; i++) assert.notEqual(r1.out[i], r1.out[i - 1]);
  // Exatamente uma chamada ao RNG por sorteio (sequência da partida preservada)
  const ref = createRNG(1234);
  for (let i = 0; i < 300; i++) ref.next();
  assert.equal(r1.after, ref.next());

  const table = [
    { name: "Vasco", pts: 0, w: 0, gd: 0, gf: 0 },
    { name: "Atlético-MG", pts: 0, w: 0, gd: 0, gf: 0 },
    { name: "Bahia", pts: 0, w: 0, gd: 0, gf: 0 },
  ];
  table.sort(
    (a, b) => b.pts - a.pts || b.w - a.w || b.gd - a.gd || b.gf - a.gf || LeagueRendererMod.compareTeamNames(a, b),
  );
  assert.deepEqual(table.map((t) => t.name), ["Atlético-MG", "Bahia", "Vasco"]);

  const flag = UiGraphicsMod.getFlag("Paraguay");
  assert.ok(flag.includes('title="Paraguai"'), flag);
  assert.ok(flag.includes("flagcdn.com/py.svg"));
});

test("Baixos: artigo da competição e vírgula decimal", async () => {
  const { formatMoney } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appUtils.js")).href
  );
  const { porCompeticao, validoPorCompeticao } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/i18nPtBr.js")).href
  );
  assert.equal(porCompeticao("Brasileirão"), "pelo Brasileirão");
  assert.equal(porCompeticao("Premier League"), "pela Premier League");
  assert.equal(porCompeticao("Copa do Brasil"), "pela Copa do Brasil");
  assert.equal(validoPorCompeticao("Brasileirão", "f"), "válida pelo Brasileirão");

  assert.equal(formatMoney(80_000_000), "€80,0M");
  assert.equal(formatMoney(1_250_000_000), "€1,25B");
  assert.equal(formatMoney(-1500), "-€2K");
});

test("Calendário do Painel: jogo de hoje marcado com o anel de hoje e o adversário na dica", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  const vasco = realTeamsList.find(
    (t) => t.name.toLowerCase().includes("vasco") && t.league === "Brasileirão Série A",
  );
  await StorageMod.createSlot("CalPainel", vasco.file, vasco.name);
  await StorageMod.setCurrentTeamFile(vasco.file);
  await LeagueCoreMod.autoInitLeague();
  const ld = await StorageMod.getLeagueData();

  // Carreira nova: a data interna é o dia do próximo jogo (fonte única)
  const info = {
    name: "Teste",
    teamName: vasco.name,
    teamFile: vasco.file,
    currentDate: "2026-01-01",
    weekDayOffset: 0,
    calendarType: "br",
    budget: 0,
  };
  const next = LeagueCoreMod.getNextUserFixture(ld, vasco.file, info);
  assert.ok(next, "sem próximo jogo");
  info.currentDate = next.dateISO;
  assert.equal(LeagueCoreMod.getNextUserFixture(ld, vasco.file, info).dateISO, info.currentDate);
  await StorageMod.saveCoachInfo(info);

  const RenderMod = await import(
    pathToFileURL(path.resolve(__dirname, "../script/ui/render.js")).href
  );
  const grid = mockDom.byId.get("calendarGrid");
  grid.children.length = 0;
  // O feed de notícias é disparado sem await e usa style.setProperty (fora do
  // mock): tira o #newsFeed só durante esta chamada para isolar o calendário.
  const newsFeed = mockDom.byId.get("newsFeed");
  mockDom.byId.delete("newsFeed");
  try {
    await RenderMod.updateDashboardCoach(info);
  } finally {
    mockDom.byId.set("newsFeed", newsFeed);
  }

  // Painel novo (referência de 16/12): hoje tem o anel amarelo, e o jogo de hoje
  // vem da agenda única, com o adversário na dica da célula.
  const today = Number(info.currentDate.slice(8, 10));
  const cells = [...String(grid.innerHTML).matchAll(/<div class="(pn-cd[^"]*)"(?: data-t="([^"]*)")?><span class="bg[^"]*"[^>]*><\/span><span class="dd">(\d+)<\/span>|<div class="(pn-cd[^"]*)"(?: data-t="([^"]*)")?><span class="dd">(\d+)<\/span>/g)]
    .map((m) => ({ cls: m[1] || m[4], tip: m[2] || m[5] || "", day: Number(m[3] || m[6]) }));
  const hj = cells.filter((c) => /\bhj\b/.test(c.cls));
  assert.equal(hj.length, 1, "um único dia marcado como hoje");
  assert.equal(hj[0].day, today, "o anel de hoje fica no dia da carreira");
  assert.match(hj[0].cls, /\bg\b/, "hoje tem jogo: célula com a cor da competição");
  assert.match(hj[0].tip, /· hoje$/);
  assert.ok(hj[0].tip.includes(LeagueCoreMod.getNextUserFixture(ld, vasco.file, info).opponentName.split(" ")[0]), hj[0].tip);
  assert.equal(cells.filter((c) => /próximo jogo/.test(c.tip)).length, 0, "o próximo jogo é o de hoje");
});

test("Pós-jogo: o que mudou na tabela mostra posição antes/depois e os vizinhos", () => {
  const t = (name, pts, gd, extra = {}) => ({ name, pts, gd, w: 0, gf: 0, ...extra });
  const updatedLeague = { divisions: [{ name: "Série A", table: [t("A", 9, 5), t("B", 7, 3), t("Vasco", 6, 2, { isUser: true }), t("D", 4, 0), t("E", 1, -4)] }] };
  const html = MatchPostGameMod.leagueChangeHtml({ competitionName: "Série A", leagueBefore: { pos: 5 }, updatedLeague });
  assert.match(html, /mx-chg-pos up"><b>3º<\/b><span>▲ 2 posições<\/span><small>antes 5º<\/small>/);
  const rows = [...html.matchAll(/<tr class="(me)?"><td>(\d+)º<\/td><td>([^<]+)<\/td><td class="n">(\d+)<\/td><td class="n">([+-]?\d+)<\/td>/g)].map((m) => `${m[2]} ${m[3]} ${m[4]} ${m[5]}${m[1] ? " *" : ""}`);
  assert.deepEqual(rows, ["2 B 7 +3", "3 Vasco 6 +2 *", "4 D 4 0"]);
  const top = MatchPostGameMod.leagueChangeHtml({ leagueBefore: { pos: 1 }, updatedLeague: { divisions: [{ table: [t("Vasco", 3, 1, { isUser: true }), t("B", 0, -1)] }] } });
  assert.match(top, /mx-chg-pos flat"><b>1º<\/b><span>= era 1º<\/span>/);
  assert.equal(MatchPostGameMod.leagueChangeHtml({ updatedLeague: { divisions: [{ table: [t("B", 0, 0)] }] } }), "", "sem o time do usuário, nada");
});

test("Pós-jogo: rival que saiu aparece nas notas, com sorteio isolado e estável", () => {
  const subs = [
    { side: "away", outName: "Saiu Um", outPos: "MC", inName: "Entrou Um", label: "60'" },
    { side: "home", outName: "Nosso", outPos: "CA", inName: "Nosso Reserva", label: "70'" },
    { side: "away", outName: "Já Listado", outPos: "CA", inName: "Entrou Dois", label: "75'" },
  ];
  const args = { substitutions: subs, present: [{ name: "Já Listado" }], awayScorers: ["Saiu Um"], isWin: false, isDraw: false, matchSeed: 424242 };
  const a = MatchPostGameMod.opponentLeaversReport(args);
  assert.deepEqual(a.map((p) => [p.name, p.pos]), [["Saiu Um", "MC"]], "só rival, sem repetir quem já está na lista");
  assert.ok(a[0].rating >= 72 && a[0].rating <= 88, `gol conta na nota (${a[0].rating})`);
  assert.deepEqual(MatchPostGameMod.opponentLeaversReport(args), a, "mesma semente, mesma nota");
});

test("Pós-jogo: mensagem da inbox mostra xG com vírgula decimal", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  await StorageMod.createSlot("PosJogoXG", "vasco.json", "Vasco");
  await StorageMod.saveCoachInfo({ teamName: "Vasco", currentDate: "2026-02-04", budget: 1_000_000 });
  const { createRNG } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/rng.js")).href
  );
  const squad = [{ id: "p1", name: "Jogador Um", aptitude: ["MC"], ovr: 75 }];
  await MatchPostGameMod.handleMatchPostGame({
    homeScore: 2,
    awayScore: 0,
    matchInfo: { home: "Vasco" },
    currentOpponent: { name: "Rival FC", ovr: 70 },
    homePlayedIds: ["p1"],
    homeScorersIds: [],
    homeCards: [],
    homeScorers: [],
    awayScorers: [],
    homeAssists: [],
    awayAssists: [],
    leagueData: null,
    currentMatchDate: null,
    homeInjuriesList: [],
    homeFitnessTracker: {},
    homeAssistsIds: [],
    homeTacklesIds: [],
    isLeagueMatch: false,
    isCupMatch: false,
    isContinentalMatch: false,
    awayActivePlayers: [],
    closeSimulationView: () => {},
    squad,
    applyMatchResults: async () => {},
    registerMatchResult: async () => {},
    matchStats: { homePossession: 58, homeShots: 14, awayShots: 6, homeXG: 2.08, awayXG: 0.62 },
    rng: createRNG(42),
  });

  const msg = (await StorageMod.getInbox()).find((m) => m.type === "match-result");
  assert.ok(msg, "mensagem pós-jogo não gravada na inbox");
  assert.ok(msg.longDesc.includes("xG 2,08 x 0,62"), msg.longDesc);
  assert.doesNotMatch(msg.longDesc, /xG \d+\.\d/);
  assert.doesNotMatch(msg.longDesc, /x \d+\.\d{2}/);
});

test("Cache: todos os módulos internos são importados com a versão de appVersion.js", () => {
  const { readAppVersion, listModules, syncIndexHtml } = require("./sync_version.js");
  const version = readAppVersion();
  const html = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");

  // index.html em dia com a versão (senão falta rodar `npm run version:sync`).
  assert.equal(syncIndexHtml(html, version, listModules()), html,
    "index.html desatualizado: rode `npm run version:sync`");

  // Todo ?v= local (CSS, scripts e entrada uiMain.js) usa a mesma versão.
  const refs = [...html.matchAll(/(?:css|script)\/[^"'?\s]+\?v=([\w.-]+)/g)].map((m) => m[1]);
  assert.ok(refs.length > 0);
  for (const v of refs) assert.equal(v, version);
  assert.ok(html.includes(`"./script/ui/uiMain.js?v=${version}"`), "entrada uiMain.js sem a versão atual");

  // O rodapé mostra a mesma versão.
  assert.ok(html.includes(`Versão ${version}`), "rodapé sem a versão atual");

  // O import map versiona cada módulo de script/, inclusive os importados sem ?v.
  const mapJson = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  assert.ok(mapJson, "import map ausente no index.html");
  const imports = JSON.parse(mapJson[1]).imports;
  for (const mod of listModules()) {
    assert.equal(imports[`./${mod}`], `./${mod}?v=${version}`, `módulo sem versão: ${mod}`);
  }
  // O mapa precisa vir antes do primeiro <script type="module">.
  assert.ok(html.indexOf('type="importmap"') < html.indexOf('type="module"'));
});

test("Lucide: o bundle local e versionado renderiza os ícones usados pelo app", () => {
  const vm = require("node:vm");
  const { readAppVersion, listModules, syncIndexHtml } = require("./sync_version.js");
  const read = (file) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)];
  const lucideSources = scripts.filter(([, src]) => /lucide/i.test(src));
  const bundlePath = "assets/vendor/lucide/lucide.min.js";
  assert.deepEqual(lucideSources.map(([, src]) => src), [bundlePath + "?v=" + readAppVersion()]);
  assert.doesNotMatch(html, /unpkg\.com/i);
  assert.ok(syncIndexHtml(html, "99.0.0", listModules()).includes(bundlePath + "?v=99.0.0"));
  const onload = lucideSources[0][0].match(/\bonload="([^"]+)"/);
  assert.ok(onload, "inicialização do Lucide ausente");

  const names = new Set();
  for (const file of ["index.html", ...listModules()]) {
    const fullPath = path.resolve(__dirname, "..", file);
    if (!fs.existsSync(fullPath)) continue;
    const source = read(file);
    for (const pattern of [
      /data-lucide\s*=\s*["']([\w-]+)["']/g,
      /\b(?:renderEmptyState\(\s*|setIconLabel\([^,]+,\s*)["']([\w-]+)["']/g,
      /\bstatCard\([^,\r\n]+,\s*.*?,\s*[^,\r\n]+,\s*["']([\w-]+)["']/g,
      /\b(?:item|selectedItem)\.icon\s*\|\|\s*["']([\w-]+)["']/g,
    ]) {
      for (const [, name] of source.matchAll(pattern)) names.add(name);
    }
    // Notícias, escudos de competição e seus nomes escolhidos por condição.
    for (const [, value] of source.matchAll(/\b(?:icon\s*[:=]|resIcon\s*=)\s*([^,;\r\n]+)/g)) {
      for (const [, name] of value.matchAll(/["']([\w-]+)["']/g)) names.add(name);
    }
  }
  assert.ok(names.has("layout-template"), "ícone da Prancheta ausente");

  const bundle = read(bundlePath);
  for (const globals of [{}, { exports: {}, module: {} }]) {
    const rendered = new Map();
    const placeholders = [...names].map((name) => ({
      attributes: [],
      getAttribute: () => name,
      outerHTML: '<i data-lucide="' + name + '"></i>',
      parentNode: { replaceChild: (svg) => rendered.set(name, svg) },
    }));
    const context = vm.createContext({
      ...globals,
      console: { warn: assert.fail, error: assert.fail },
      document: {
        querySelectorAll: (selector) => selector === "[data-lucide]" ? placeholders : [],
        createElementNS: (_namespace, tag) => createMockElement(tag),
      },
    });
    context.window = context;
    vm.runInContext(bundle, context, { filename: bundlePath });
    vm.runInContext(onload[1], context, { filename: "index.html:onload" });
    for (const name of names) {
      assert.equal(rendered.get(name)?.tagName, "SVG", "ícone inválido: " + name);
    }
  }
});


test("Graves: Voltar com regra única (ícone, rótulo com destino e destino previsível)", async () => {
  const BackNav = await import(pathToFileURL(path.resolve(__dirname, "../script/ui/backNav.js")).href);
  const read = (rel) => fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");
  const sources = {
    "index.html": read("index.html"),
    "script/ui/render.js": read("script/ui/render.js"),
    "script/ui/teams.js": read("script/ui/teams.js"),
    "script/ui/uiEvents.js": read("script/ui/uiEvents.js"),
    "script/international/internationalUI.js": read("script/international/internationalUI.js"),
  };

  // Nenhum rótulo solto de Voltar ("VOLTAR", "← VOLTAR", "MODALIDADE", "CAMPEONATOS").
  for (const [file, src] of Object.entries(sources)) {
    assert.doesNotMatch(src, />\s*(?:←\s*)?VOLTAR(?:\s+AO\s+\w+)?\s*</, `${file}: Voltar sem destino`);
    assert.doesNotMatch(src, /<\/i>\s*(?:MODALIDADE|CAMPEONATOS)\s*</, `${file}: Voltar com nome de tela`);
  }
  // Os Voltar estáticos do index.html usam a mesma seta e dizem o destino.
  const staticBacks = [...sources["index.html"].matchAll(/<button[^>]*\bbtn-back\b[^>]*>([\s\S]*?)<\/button>/g)];
  assert.ok(staticBacks.length >= 5, `poucos botões Voltar padronizados: ${staticBacks.length}`);
  for (const [, inner] of staticBacks) {
    assert.match(inner, /data-lucide="arrow-left"/);
    assert.match(inner, /Voltar (?:ao|à|aos|às) /);
  }
  // Inbox: um só Voltar (o da leitura, com destino diferente, saiu).
  assert.doesNotMatch(sources["script/ui/render.js"], /inboxReaderBackBtn/);

  assert.equal(BackNav.backLabel("dashboard"), "Voltar ao Painel");
  assert.equal(BackNav.backLabel("table"), "Voltar ao Elenco");

  // Perfil do jogador: o rótulo mostra a tela de origem, a mesma que goBackView usa.
  ViewsMod.resetViewState();
  ViewsMod.switchMainView("table");
  ViewsMod.switchMainView("playerDetail");
  assert.equal(ViewsMod.getBackTarget("dashboard"), "table");
  ViewsMod.goBackView("dashboard");
  assert.equal(ViewsMod.getCurrentView(), "table");

  // Mercado (17/12): sem Voltar próprio, sai pelas abas do cabeçalho como o Painel.
  assert.doesNotMatch(sources["index.html"], /navTransferDashboardBtn/);
});

test("Graves: Painel abre sem piscar o menu e o cabeçalho não muda de lugar", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
  const css = fs.readFileSync(path.resolve(__dirname, "../css/base.css"), "utf8");
  const initJs = fs.readFileSync(path.resolve(__dirname, "../script/ui/init.js"), "utf8");

  // Clique no clube recarrega com fut_jump_to_dash: o <head> já esconde o menu e mostra carregamento.
  const head = html.slice(0, html.indexOf("<body"));
  assert.match(head, /fut_jump_to_dash[\s\S]{0,120}classList\.add\("boot-jump"\)/);
  assert.match(html, /id="bootLoadingScreen"/);
  assert.match(css, /\.boot-jump #mainMenuScreen/);
  assert.ok((initJs.match(/endBootJump\(\)/g) || []).length >= 2, "init.js precisa liberar a tela no fim e em erro");

  // Cabeçalho acima do conteúdo, fora do main-wrapper; a barra lateral saiu com a Prancheta nova.
  const iHeader = html.indexOf('<header class="app-header">');
  const iBody = html.indexOf('<div class="app-body">');
  const iWrapper = html.indexOf('<div class="main-wrapper"');
  assert.ok(iHeader > 0 && iHeader < iBody && iBody < iWrapper);
  assert.doesNotMatch(html, /class="sidebar"|class="bottom-bench"/);
});

test("Médios: Carregar Jogo com rodapé fixo, fontes, setas, capitão, emojis e linhas clicáveis", () => {
  const read = (rel) => fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");
  const html = read("index.html");
  const uiEvents = read("script/ui/uiEvents.js");
  const css = ["base", "components", "ui", "views", "league", "simulation", "board"]
    .map((n) => read(`css/${n}.css`)).join("\n");
  const scripts = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.resolve(__dirname, "..", dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith(".js")) scripts.push([rel, read(rel)]);
    }
  };
  walk("script");
  const allSources = [["index.html", html], ...scripts];

  // 4. Carregar Jogo: só a lista rola; Importar Backup e Voltar ficam fora dela.
  const listStart = uiEvents.indexOf('<div class="load-game-list">');
  const footer = uiEvents.indexOf('<div class="load-game-footer">');
  assert.ok(listStart > 0 && footer > listStart, "rodapé do Carregar Jogo fora da lista");
  assert.ok(uiEvents.slice(footer, footer + 600).includes("importSaveBackupBtn"));
  assert.match(css, /\.load-game-list\s*{[^}]*max-height[^}]*overflow-y: auto/);

  // 5. Bancos com rolagem visível e Prancheta que escala pela janela.
  assert.match(css, /#subInList\s*{[^}]*scrollbar-color/);
  assert.match(css, /#boardView {[^}]*container-type: size/);

  // 6. Duas famílias (título e corpo), uma só seta e sem ©️.
  assert.doesNotMatch(css, /--font-mono|JetBrains/);
  assert.doesNotMatch(html, /JetBrains/);
  const families = new Set([...html.matchAll(/family=([A-Za-z+]+)/g)].map((m) => m[1]));
  assert.deepEqual([...families].sort(), ["Barlow+Condensed", "Outfit"]);
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{23E9}-\u{23FA}]/u;
  for (const [file, src] of allSources) {
    assert.doesNotMatch(src, /[➔›]|©️/, `${file}: glifo de seta/capitão fora do padrão`);
    for (const m of src.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)) {
      const text = m[1].replace(/<[^>]+>/g, "");
      assert.doesNotMatch(text, emoji, `${file}: emoji em botão: ${text.trim().slice(0, 40)}`);
    }
  }

  // 7. Linhas de tabela só parecem clicáveis quando abrem algo.
  assert.match(css, /\.roster-table tr\s*{\s*cursor: default;/);
  assert.match(css, /\.roster-table tr\.is-clickable:hover/);
  assert.match(read("script/ui/uiTableView.js"), /tr\.classList\.add\("is-clickable"\);\s*[\s\S]{0,6000}tr\.onclick/);
});

test("Baixos: xG, dinheiro, OVR inteiro, pós-jogo na ordem do placar, saída única e Mercado vazio", async () => {
  const read = (rel) => fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");
  const Cards = await import(pathToFileURL(path.resolve(__dirname, "../script/ui/cardComponents.js")).href);
  const html = read("index.html");
  const render = read("script/ui/render.js");
  const simCore = read("script/simulation/simCore.js");
  const css = ["components", "ui"].map((n) => read(`css/${n}.css`)).join("\n");

  // xG nunca vira "XG" em rótulo uppercase. Rodada 2, C3: a barra rápida (posse,
  // chutes, xG) sob a narração saiu; os números vivem só no painel Estatísticas.
  assert.doesNotMatch(html, /simQuickStatsBar|simQuickPoss|simQuickShots|simQuickXG/);
  // Maquete de 16/12: rótulo curto "xG" (sem "(Expectativa)"), ainda protegido do uppercase.
  assert.match(simCore, /<span class="keep-case">xG<\/span>/);
  assert.match(css, /\.keep-case[^{]*{[^}]*text-transform: none/);

  // Dinheiro num formato só (€80,0M): Finanças usa formatMoney.
  assert.doesNotMatch(render, /toFixed\(2\)\.replace\("\.", ","\)\}M/);
  assert.match(render, /const formatVal = \(v\) => formatMoney\(v\);/);

  // OVR inteiro em todo lugar.
  assert.equal(Cards.formatOvr(78.6), "79");
  assert.match(Cards.renderOvrBadge(78.6, 1), />79<\/span>$/);

  // Pós-jogo: estatísticas na ordem mandante x visitante, como o placar.
  assert.equal(
    MatchPostGameMod.formatPostGameStats({ homePossession: 58, homeShots: 14, awayShots: 6, homeXG: 2.08, awayXG: 0.62 }, true),
    "Posse 58% x 42% | Chutes 14 x 6 | xG 2,08 x 0,62",
  );
  assert.equal(
    MatchPostGameMod.formatPostGameStats({ homePossession: 58, homeShots: 14, awayShots: 6, homeXG: 2.08, awayXG: 0.62 }, false),
    "Posse 42% x 58% | Chutes 6 x 14 | xG 0,62 x 2,08",
  );

  // Fim de partida: só "Finalizar e Salvar"; "Sair da Partida" some e volta no jogo seguinte.
  assert.match(simCore, /const showFinalizeButton = \(\) => {[\s\S]{0,600}closeSimEl\.style\.display = "none"/);
  assert.match(simCore, /closeSimBtnEl\.style\.display = "";/);
  assert.match(simCore, /penaltiesBtn\.style\.display = "block";[\s\S]{0,250}closeSimDuringPens\.style\.display = "none"/);
  assert.match(simCore, /catch \(err\)[\s\S]{0,900}closeSimAfterError\.style\.display = ""/);

  // Contraste do rodapé.
  assert.match(css, /\.footer-version {[^}]*color: var\(--text-muted\)/);

  // Selo de não lidas da inbox numa linha só.
  assert.match(read("css/views.css"), /\.inbox-unread-pill {[^}]*white-space: nowrap;[^}]*flex-shrink: 0;/);

  // Subtítulo do menu com quebra equilibrada.
  assert.match(html, /<span class="nowrap">Corner Tactical Manager<\/span> &bull; <span class="nowrap">Simulador Tático de Futebol<\/span>/);
  assert.match(css, /\.subtitle-main {\s*text-wrap: balance;/);

  // Mercado: toda lista vazia diz o que aconteceu e o que fazer.
  assert.match(Cards.renderEmptyState("search", "Nada"), /class="empty-state"[\s\S]*Nada/);
  assert.match(html, /id="transferResultsList"[\s\S]{0,400}class="empty-state"/);
  const market = read("script/ui/marketView.js");
  assert.ok((market.match(/\bempty\("/g) || []).length >= 4);
});

test("Contratos: zerado sai de graça respeitando 11 atletas e goleiro; renovação custa 3 salários", async () => {
  const AppCore = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appCore.js")).href
  );
  const Fin = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/financeEngine.js")).href
  );
  const mk = (id, extra = {}) => ({ id, name: `J${id}`, position: "MC", contractMonths: 12, ...extra });

  // Elenco de 14 com 3 contratos zerados: todos saem.
  const big = [mk(1, { aptitude: ["GOL"] }), ...Array.from({ length: 13 }, (_, i) => mk(i + 2))];
  big[3].contractMonths = 0;
  big[5].contractMonths = 0;
  big[7].contractMonths = 0;
  assert.deepEqual(AppCore.selectExpiredContractDepartures(big).map((p) => p.id), [4, 6, 8]);

  // Com 12 atletas, só um sai: o elenco não fica abaixo de 11.
  const twelve = big.slice(0, 12);
  assert.equal(AppCore.selectExpiredContractDepartures(twelve).length, 1);

  // Único goleiro com contrato zerado fica; contrato em 1 mês não sai.
  const gkOnly = [mk(1, { aptitude: ["GOL"], contractMonths: 0 }), ...Array.from({ length: 13 }, (_, i) => mk(i + 2, { contractMonths: 1 }))];
  assert.deepEqual(AppCore.selectExpiredContractDepartures(gkOnly), []);

  // Titular que sai é trocado pelo reserva da mesma posição: a escalação não desliza.
  const pos = ["GOL", "ZAG", "ZAG", "LD", "LE", "VOL", "MC", "MC", "PE", "PD", "ATA"];
  const starters = pos.map((a, i) => mk(100 + i, { aptitude: [a], status: "titular" }));
  const bench = [
    mk(200, { aptitude: ["GOL"], status: "reserva" }),
    mk(201, { aptitude: ["ZAG"], status: "reserva" }),
    mk(202, { aptitude: ["ATA"], status: "reserva" }),
  ];
  starters[1].contractMonths = 0; // zagueiro titular com contrato encerrado
  AppCore.squad.splice(0, AppCore.squad.length, ...starters, ...bench);
  const valid = AppCore.squad.filter(Boolean);
  const gone = AppCore.releaseExpiredContracts(valid);
  assert.deepEqual(gone.map((x) => x.id), [101]);
  assert.deepEqual(
    AppCore.squad.slice(0, 11).map((x) => x.aptitude[0]),
    pos,
    "cada posição da escalação continua com a mesma função",
  );
  assert.equal(AppCore.squad[1].id, 201);
  assert.equal(valid.length, 13);
  AppCore.squad.splice(0, AppCore.squad.length);

  // Saída e migração só no fechamento do mês, dentro do laço mensal (função diária).
  const core = fs.readFileSync(path.resolve(__dirname, "../script/core/dayClock.js"), "utf8");
  const loop = core.indexOf("for (let m = 0; m < monthsToClose; m++)");
  const release = core.indexOf("releaseExpiredContracts(validSquad));");
  const payroll = core.indexOf("processMonthlyFinances(coach, validSquad", loop);
  assert.ok(loop > 0 && loop < release && release < payroll, "saída dentro do laço mensal, antes da folha");
  assert.match(core, /if \(!coach\.contractExpiryRule\)/);

  // Contratos iniciais espalhados entre 12 e 48 meses, repetíveis pela semente.
  const Rng = await import(pathToFileURL(path.resolve(__dirname, "../script/core/rng.js")).href);
  const team = () => Array.from({ length: 25 }, (_, i) => ({ id: `p${i}` }));
  Rng.setCareerSeed(31337);
  const c1 = Fin.assignInitialContracts(team()).map((x) => x.contractMonths);
  const c2 = Fin.assignInitialContracts(team()).map((x) => x.contractMonths);
  Rng.setCareerSeed(4);
  const c3 = Fin.assignInitialContracts(team()).map((x) => x.contractMonths);
  Rng.setCareerSeed(null);
  assert.deepEqual(c1, c2);
  assert.notDeepEqual(c1, c3);
  assert.ok(c1.every((m) => Number.isInteger(m) && m >= 12 && m <= 48));
  assert.ok(new Set(c1).size >= 8, "elenco não vence todo no mesmo mês");
  const teamsSrc = fs.readFileSync(path.resolve(__dirname, "../script/ui/teams.js"), "utf8");
  assert.ok(
    teamsSrc.indexOf("setCareerSeed(coachData.careerSeed);") < teamsSrc.indexOf("assignInitialContracts(userInitialSquad);") &&
      teamsSrc.indexOf("assignInitialContracts(userInitialSquad);") < teamsSrc.indexOf("await Storage.saveSquad(userInitialSquad);"),
  );

  const p = { id: 9, overall: 80, age: 25 };
  assert.equal(Fin.getContractRenewalCost(p), Fin.getPlayerMonthlyWage(p) * 3);
  assert.equal(Fin.CONTRACT_RENEWAL_MONTHS, 24);

  const render = fs.readFileSync(path.resolve(__dirname, "../script/ui/render.js"), "utf8");
  assert.match(render, /\(p\.contractMonths \?\? 24\) \/ 12/, "contrato 0 não pode aparecer como 2a 0m");
  assert.match(render, /id="detailRenewBtn"/);
});

test("Jogar único no cabeçalho e caixa em Finanças", () => {
  const render = fs.readFileSync(path.resolve(__dirname, "../script/ui/render.js"), "utf8");
  const html = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
  const header = html.slice(html.indexOf('<header class="app-header">'), html.indexOf("</header>"));
  // Decisão de 14/12: Caixa, Treinador e DNA saem do cabeçalho.
  assert.doesNotMatch(header, /id="dashBudget"/);
  assert.doesNotMatch(header, /id="dashCoachStyle"/);
  assert.match(header, /id="headerMenu"[^>]*>[\s\S]*id="dashCoachName"/);
  assert.match(html, /id="boardStyle"/, "o estilo de jogo fica na Prancheta");
  // Pedido de 16/12 (maquete do Painel): o único Jogar, amarelo, fica no canto direito do cabeçalho.
  assert.match(header, /<div class="app-header-actions">\s*<!--[^>]*-->\s*<button id="simulateMatchBtn" type="button" class="app-play-btn">[\s\S]*Jogar[\s\S]*id="headerPlayMatch"/);
  const card = html.slice(html.indexOf('class="pn-nx"'), html.indexOf('class="pn-row2"'));
  assert.doesNotMatch(card, /simulateMatchBtn/, "o cartão do próximo jogo não repete o Jogar");
  assert.match(card, /id="dashNextBand" class="mx-theme pn-th"/, "faixa do próximo jogo com o tema da competição");
  assert.equal((html.match(/id="simulateMatchBtn"/g) || []).length, 1, "um Jogar só, no cabeçalho");
  assert.doesNotMatch(html, /sidebarSimulateMatchBtn/, "Ir para o jogo da barra lateral continua fora");
  // Tempo dia a dia: o mesmo botão amarelo é Jogar no dia do jogo e Continuar antes dele;
  // "Ir até o jogo" é discreto (estilo do ⋯), nunca amarelo.
  assert.equal((header.match(/class="app-play-btn"/g) || []).length, 1, "um botão amarelo só no cabeçalho");
  assert.match(header, /<button id="headerSkipToMatchBtn" type="button" class="header-menu-btn header-skip-btn"[^>]*hidden>/);
  const painel = fs.readFileSync(path.resolve(__dirname, "../script/ui/painel.js"), "utf8");
  // Data FIFA (etapa 2): no dia da etapa o verbo vem da janela (Simular, ou Jogar se a seleção do usuário joga).
  assert.match(painel, /playLabel\.textContent = playDay \? \(fifaLabel \? fifaLabel\.verb : "Jogar"\) : "Continuar"/);
  assert.match(painel, /skipBtn\.hidden = playDay/);
  const events = fs.readFileSync(path.resolve(__dirname, "../script/ui/uiEvents.js"), "utf8");
  assert.match(events, /getElementById\("simulateMatchBtn"\)\s*\?\.addEventListener\("click", \(\) => onHeaderPlay\(\)\)/);
  assert.match(events, /getElementById\("headerSkipToMatchBtn"\)\s*\?\.addEventListener\("click", \(\) => onSkipToMatch\(\)\)/);
  const controls = fs.readFileSync(path.resolve(__dirname, "../script/ui/dayControls.js"), "utf8");
  assert.match(controls, /isMatchDay\(coach\)\) return openPreMatch\(\);\s*return run\(\(\) => advanceOneDay\(\)\)/, "Jogar só no dia do jogo; antes, um dia");
  const step = render.slice(render.indexOf("// Atualiza o cabeçalho fixo"), render.indexOf("export function renderMatchHistory"));
  assert.match(step, /getElementById\("dashGameDate"\)/);
  assert.doesNotMatch(step, /dashboardView/, "refresh do cabeçalho não pode depender do Painel visível");
});

test("Renovação: janela de 12 meses, teto de 60, aumento de 10% e recusa por perfil", async () => {
  const Fin = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/financeEngine.js")).href
  );
  assert.equal(Fin.canRenewContract({ contractMonths: 13 }), false);
  assert.equal(Fin.canRenewContract({ contractMonths: 12 }), true);
  assert.equal(Fin.canRenewContract({ contractMonths: 0 }), true);
  assert.equal(Fin.renewedContractMonths({ contractMonths: 12 }), 36);
  assert.equal(Fin.renewedContractMonths({ contractMonths: 50 }), 60, "vínculo não passa de 60 meses");

  const base = { id: 1, marketValue: 40_000_000 };
  const raised = { ...base, wageMultiplier: 1.1 };
  assert.equal(Fin.getPlayerMonthlyWage(raised), Math.round(Fin.getPlayerMonthlyWage(base) * 1.1));
  assert.equal(Fin.getPlayerMonthlyWage({ ...base, wageMultiplier: 0 }), Fin.getPlayerMonthlyWage(base));

  const young = Fin.getRenewalRefusalChance({ ovr: 70, age: 23 });
  const star = Fin.getRenewalRefusalChance({ ovr: 86, age: 24 });
  const veteranStar = Fin.getRenewalRefusalChance({ ovr: 86, age: 33 });
  assert.ok(young < star && star < veteranStar && veteranStar <= 0.5);

  const editor = fs.readFileSync(path.resolve(__dirname, "../script/player/playerEditor.js"), "utf8");
  assert.match(editor, /careerRNG\("renewal", p\.id, monthKey\)/, "recusa pela semente, fixa no mês");
  assert.match(editor, /renewalRefusedMonth === monthKey/);
  const render = fs.readFileSync(path.resolve(__dirname, "../script/ui/render.js"), "utf8");
  assert.match(render, /formatMoney\(getPlayerMonthlyWage\(p\)\)\} \/mês/, "ficha mostra o salário real da folha");
});

test("Sem clube: liberado vai para a lista do Mercado por 6 meses", async () => {
  const Fin = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/financeEngine.js")).href
  );
  const released = [{ id: 7, name: "Lino", captain: true, status: "titular", wageMultiplier: 1.21, renewalRefusedMonth: "2026-03", contractMonths: 0 }];
  const entries = Fin.toFreeAgentEntries(released, "2026-04-01", "Meu Clube");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].since, "2026-04");
  assert.equal(entries[0].fromClub, "Meu Clube");
  assert.equal(entries[0].player.name, "Lino");
  const hurt = Fin.toFreeAgentEntries([{ id: 8, injuryGames: 2, suspensionGames: 1, matchStatus: "injury" }], "2026-04-01")[0].player;
  assert.equal("injuryGames" in hurt || "suspensionGames" in hurt || "matchStatus" in hurt, false, "lesão/suspensão não acompanham");
  for (const k of ["captain", "status"]) {
    assert.equal(k in entries[0].player, false, `${k} não acompanha o jogador liberado`);
  }
  // Salário com aumentos e recusa do mês acompanham: deixar vencer não sai melhor que renovar.
  assert.equal(entries[0].player.wageMultiplier, 1.21);
  assert.equal(entries[0].player.renewalRefusedMonth, "2026-03");
  assert.equal(Fin.pruneFreeAgents(entries, "2026-09-15").length, 1, "5 meses: ainda na lista");
  assert.equal(Fin.pruneFreeAgents(entries, "2026-10-01").length, 0, "6 meses: sai da lista");
  assert.equal(Fin.pruneFreeAgents(entries, "2027-01-01").length, 0);

  const core = fs.readFileSync(path.resolve(__dirname, "../script/core/dayClock.js"), "utf8");
  assert.match(core, /toFreeAgentEntries\(departedByContract, date/);
  assert.match(core, /if \(monthsToClose > 0\) \{\s*coach\.freeAgents = pruneFreeAgents/);
  const market = fs.readFileSync(path.resolve(__dirname, "../script/ui/marketView.js"), "utf8");
  assert.match(market, /free: \["sf", "Sem clube"\]/);
  assert.match(market, /signFreeAgent\(d\.free\)/);
  const editor = fs.readFileSync(path.resolve(__dirname, "../script/player/playerEditor.js"), "utf8");
  assert.match(editor, /contractMonths: FREE_AGENT_CONTRACT_MONTHS/);
});

test("Mínimo de 11: contrato zerado que não sai é prorrogado mês a mês", async () => {
  const AppCore = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appCore.js")).href
  );
  const mk = (id, extra = {}) => ({ id, name: `J${id}`, aptitude: ["MC"], contractMonths: 10, ...extra });
  // 11 atletas, um zerado: não sai e vira prorrogação de 1 mês.
  const eleven = [mk(1, { aptitude: ["GOL"] }), ...Array.from({ length: 10 }, (_, i) => mk(i + 2))];
  eleven[4].contractMonths = 0;
  assert.deepEqual(AppCore.selectExpiredContractDepartures(eleven), []);
  const rolled = AppCore.rolloverExpiredContracts(eleven);
  assert.deepEqual(rolled.map((x) => x.id), [5]);
  assert.equal(eleven[4].contractMonths, 1);
  assert.equal(eleven[4].contractRollover, true);
  // Mês seguinte com reposição (12 atletas): zera de novo e sai.
  eleven[4].contractMonths = 0;
  const twelve = [...eleven, mk(99)];
  assert.deepEqual(AppCore.selectExpiredContractDepartures(twelve).map((x) => x.id), [5]);

  const core = fs.readFileSync(path.resolve(__dirname, "../script/core/dayClock.js"), "utf8");
  const loop = core.indexOf("for (let m = 0; m < monthsToClose; m++)");
  const release = core.indexOf("releaseExpiredContracts(validSquad));");
  const rollover = core.indexOf("rolloverExpiredContracts(validSquad)");
  const payroll = core.indexOf("processMonthlyFinances(coach, validSquad", loop);
  assert.ok(release < rollover && rollover < payroll, "prorrogado entra na folha do mês");
  assert.match(core, /Contratos Prorrogados Mês a Mês/);
});

test("Revisão: renovação re-checa após o confirm, recontratado volta inteiro e elenco grava antes do coach", () => {
  const editor = fs.readFileSync(path.resolve(__dirname, "../script/player/playerEditor.js"), "utf8");
  const renew = editor.slice(editor.indexOf("export async function renewPlayerContract"), editor.indexOf("export async function signFreeAgent"));
  const confirmAt = renew.indexOf('"confirm"');
  const recheck = renew.indexOf("if (!canRenewContract(p) || p.renewalRefusedMonth === monthKey)");
  assert.ok(confirmAt > 0 && recheck > confirmAt, "janela e recusa conferidas de novo depois do confirm");
  const sign = editor.slice(editor.indexOf("export async function signFreeAgent"));
  assert.match(sign, /fitness: 100,\s*form: 0,/);
  const core = fs.readFileSync(path.resolve(__dirname, "../script/core/appCore.js"), "utf8");
  assert.match(core, /await saveToLocal\(\);\s*await Storage\.saveCoachInfo\(coach\);\s*const gameDateLabel/);
});

test("Sem clube: ex-jogador volta com o salário e pode recusar", () => {
  const editor = fs.readFileSync(path.resolve(__dirname, "../script/player/playerEditor.js"), "utf8");
  const sign = editor.slice(editor.indexOf("export async function signFreeAgent"), editor.indexOf("export async function releasePlayer"));
  assert.match(sign, /p\.renewalRefusedMonth === monthKey/);
  assert.match(sign, /careerRNG\("fa-sign", faId, monthKey\)\.next\(\) < getRenewalRefusalChance\(p\)/);
  const roll = sign.indexOf('careerRNG("fa-sign"');
  assert.ok(roll > 0 && roll < sign.indexOf("recordFinanceTransaction"), "luvas só depois de aceitar");
  assert.doesNotMatch(sign, /wageMultiplier/, "não zera os aumentos ao voltar");
});

test("Temporada: save legado anuncia antes, restaura backup e repõe o goleiro aposentado", async (t) => {
  const AppCore = await import("../script/core/appCore.js");
  const Rng = await import("../script/core/rng.js");
  await StorageMod.clearAll();
  await StorageMod.createSlot("Legado", "old.json", "Clube");
  await StorageMod.saveCoachInfo({ currentDate: "2026-12-15", calendarType: "br", teamName: "Clube" });
  const positions = ["GOL", "LE", "ZE", "ZD", "LD", "VOL", "MC", "MEI", "PE", "CA", "PD"];
  await StorageMod.saveSquad({ squad: positions.map((pos, i) => ({
    id: i + 1, name: "Atleta " + (i + 1), ovr: 73, age: i === 0 ? "45" : i === 8 ? 32 : 25,
    aptitude: [pos], captain: i === 0, goals: 3, number: i + 1, nationality: "Brazil",
  })) });
  assert.equal(await AppCore.initSystem(), true);
  assert.ok(Number.isInteger((await StorageMod.getCoachInfo()).careerSeed));
  assert.ok(AppCore.squad.every((p) => !p.retiresAfterSeason && !p.academyPotential));

  const first = { baseYear: 2026, startMonth: 0 };
  const second = { baseYear: 2027, startMonth: 0 };
  const wingerAnnounces = Rng.careerRNG("retirement", 2027, 9).chance(0.08);
  const append = t.mock.method(StorageMod, "appendInboxMessage", async () => { throw new Error("Falha no inbox"); });
  await assert.rejects(AppCore.advanceSeason({ showModal: false, league: first }), /Falha no inbox/);
  append.mock.restore();

  const interrupted = await StorageMod.getSquad();
  assert.equal(interrupted[0].id, 1);
  assert.equal(interrupted[0].age, 46);
  assert.equal(interrupted[0].retiresAfterSeason, 2027);
  assert.equal(Boolean(interrupted[8].retiresAfterSeason), wingerAnnounces);
  assert.equal(interrupted.filter((p) => p.academyPotential).length, 3);
  const backup = JSON.parse(JSON.stringify(await StorageMod.exportSlot(null, { squad: AppCore.squad })));
  assert.deepEqual(backup.squad, interrupted);
  assert.equal(backup.seasonRollover.year, first.baseYear);
  const imported = await StorageMod.importSaveBundle(backup);
  assert.equal(imported.playerCount, interrupted.length);
  await StorageMod.setActiveSlot(imported.importedSlots[0].id);
  assert.equal(await AppCore.initSystem(), true);
  await AppCore.saveToLocal();
  await AppCore.advanceSeason({ showModal: false, league: first });
  await AppCore.advanceSeason({ showModal: false, league: first });
  assert.deepEqual(await StorageMod.getSquad(), interrupted);
  const inbox = await StorageMod.getInbox();
  const retirement = inbox.filter((msg) => msg.id === "retirement-2027-1");
  assert.equal(retirement.length, 1);
  assert.equal(retirement[0].savedDate, "15/12/2026", "data da virada é a data atual do jogo, não o início da temporada");
  assert.match(retirement[0].desc, /ao fim desta temporada/);
  assert.equal(inbox.filter((msg) => msg.id === "academy-intake-2027").length, 1);
  assert.equal(inbox.find((msg) => msg.id === "academy-intake-2027").savedDate, "15/12/2026", "base usa a data atual do jogo na virada");

  const coach = await StorageMod.getCoachInfo();
  coach.freeAgents = [{ player: { retiresAfterSeason: 2027 } }, { player: { name: "Disponível" } }];
  coach.proposals = [{ playerId: 1 }, { playerId: 2 }];
  const away = (id, extra) => ({ player: { id, name: "Emprestado " + id, nationality: "Brazil", ovr: 70, age: 20, goals: 9, aptitude: ["MC"], ...extra }, club: "X", since: "2027-02-01", until: "2027-12-31", option: 0, games: 0, noteSum: 0 });
  coach.market = { loansOut: [away(901), away(902, { age: 38, retiresAfterSeason: 2027 })] };
  await StorageMod.saveCoachInfo(coach);
  const report = await AppCore.advanceSeason({ showModal: false, league: second });
  await AppCore.advanceSeason({ showModal: false, league: second });
  const loans = (await StorageMod.getCoachInfo()).market.loansOut;
  assert.deepEqual(loans.map((l) => [l.player.id, l.player.age, l.player.goals]), [[901, 21, 0]], "emprestado vira o ano uma vez só, e quem ia parar para");
  const roster = await StorageMod.getSquad();
  assert.match(report.join(" "), /Atleta 1<\/strong> se aposentou/);
  assert.equal(roster.some((p) => p.id === 1), false);
  assert.equal(roster[0].aptitude[0], "GOL");
  assert.equal(roster[0].status, "titular");
  assert.equal(roster.find((p) => p.id === 2).goals, 0);
  assert.equal(roster.filter((p) => p.captain).length, 1);
  assert.ok(roster[0].academyPotential && roster.length >= 11);
  const updated = await StorageMod.getCoachInfo();
  assert.deepEqual(updated.proposals, [{ playerId: 2 }]);
  assert.deepEqual(updated.freeAgents, [{ player: { name: "Disponível" } }]);
  assert.ok(updated.retiredPlayers.some((p) => p.name === "Atleta 1" && p.nationality === "Brazil"));
});

test("Temporada encerrada: Data FIFA e amistoso não passam do início da próxima temporada", async () => {
  const Cal = await import("../script/core/fifaCalendar.js");
  const AppCore = await import("../script/core/appCore.js");
  const eu = { baseYear: 2025, startMonth: 7 };
  const br = { baseYear: 2026, startMonth: 0 };
  assert.equal(Cal.capAtNextSeason("2026-06-27", "2026-07-04", eu, { calendarType: "eu" }), "2026-07-01");
  assert.equal(Cal.capAtNextSeason("2026-05-16", "2026-05-23", eu, { calendarType: "eu" }), "2026-05-23");
  assert.equal(Cal.capAtNextSeason("2026-12-14", "2027-01-04", br, { calendarType: "br" }), "2027-01-01");
  assert.equal(Cal.capAtNextSeason("2026-07-11", "2026-07-18", eu, { calendarType: "eu" }), "2026-07-11", "save já adiantado não volta");
  assert.equal(Cal.capAtNextSeason("2026-06-27", "2026-07-04", null, {}), "2026-07-04", "sem liga, sem limite");

  const play = async (compType) => {
    await StorageMod.clearAll();
    await StorageMod.createSlot("Fim", "eu.json", "Clube");
    await StorageMod.saveCoachInfo({ careerSeed: 5, currentDate: "2026-06-27", calendarType: "eu", teamFile: "eu.json" });
    await StorageMod.saveSquad(Array.from({ length: 11 }, (_, i) => ({ id: i + 1, name: "Atleta " + i, ovr: 70, age: 24, aptitude: [i ? "MC" : "GOL"], number: i + 1 })));
    await StorageMod.saveLeagueData({ ...eu, currentRound: 39, divisions: [] });
    assert.equal(await AppCore.initSystem(), true);
    await AppCore.applyMatchResults({ 1: 7 }, [], [], [], [], [], {}, compType);
    // Próximo compromisso (tempo dia a dia: hoje é o dia seguinte ao jogo).
    return (await StorageMod.getCoachInfo()).matchDate;
  };
  assert.equal(await play("friendly"), "2026-07-01");
  assert.equal(await play("league"), "2026-07-04", "jogo oficial segue o calendário normal");

  const sim = fs.readFileSync(path.resolve(__dirname, "../script/simulation/simCore.js"), "utf8");
  // Data FIFA dia a dia: o fim da janela (próximo jogo do clube) é calculado em fifaWindow.js.
  const fifaWin = fs.readFileSync(path.resolve(__dirname, "../script/international/fifaWindow.js"), "utf8");
  assert.match(fifaWin, /seasonOver\s*\?\s*capAtNextSeason\(/, "Data FIFA usa o limite");
  assert.ok(sim.indexOf("coachInfo.currentDate >= nextSeasonStart") < sim.indexOf("await openFIFAMatchSimulation("), "aviso vem antes da Data FIFA");
});

test("Base: jovem não repete nome de quem está no clube, emprestado ou da mesma fornada", async () => {
  const AppCore = await import("../script/core/appCore.js");
  const first = ["André", "Bruno", "Daniel", "Gabriel", "Hugo", "Lucas", "Mateus", "Rafael", "Tiago", "Tomás"];
  const last = ["Alves", "Costa", "Dias", "Lima", "Martins", "Mendes", "Rocha", "Silva", "Sousa", "Vieira"];
  const names = first.flatMap((f) => last.map((l) => f + " " + l));
  const free = [7, 38, 61, 99].map((i) => names[i]);
  const taken = names.filter((n) => !free.includes(n));
  const mk = (name, i) => ({ id: i + 1, name, ovr: 70, age: 24, aptitude: [i < 2 ? "GOL" : "MC"], number: (i % 98) + 1 });
  for (const seed of [1, 2, 3]) {
    await StorageMod.clearAll();
    await StorageMod.createSlot("Nomes", "eu.json", "Clube");
    await StorageMod.saveCoachInfo({
      careerSeed: seed, currentDate: "2026-05-31", calendarType: "eu",
      market: { loansOut: [{ player: { ...mk(free[0], 500) }, club: "X", since: "2026-01-01", until: "2027-06-30", option: 0, games: 0, noteSum: 0 }] },
    });
    await StorageMod.saveSquad(taken.map(mk));
    assert.equal(await AppCore.initSystem(), true);
    await AppCore.advanceSeason({ showModal: false, league: { baseYear: 2025, startMonth: 7, gender: "male" } });
    const promoted = (await StorageMod.getSquad()).filter((p) => p.academyPotential).map((p) => p.name);
    assert.deepEqual([...promoted].sort(), free.slice(1).sort(), "semente " + seed);
  }
});

test("Carta da torcida: abre com o papel e a coluna de confiança, inclusive em save sem o dado do jogo", async () => {
  const { buildConversations, parseBody } = await import("../script/ui/inboxThreads.js");
  const { paperHtml, sideHtml } = await import("../script/ui/inboxPapers.js");
  for (const fans of [{ name: "Torcida Unida", crowd: 64, change: 4 }, { name: "Torcida Unida", crowd: 41, change: -3 }, undefined]) {
    const [conv] = buildConversations([{ id: "fan-letter-2026-02-02", savedDate: "02/02/2026", timestamp: 1, title: "Carta", desc: "", longDesc: "Vamos juntos.", fans }]);
    assert.equal(conv.style, "fans");
    const ctx = { coach: { currentDate: "2026-02-02", crowdConfidence: 60, teamName: "Clube" }, schedule: [], update: 0, choice: 0 };
    assert.ok(paperHtml(conv, conv.updates[0].msg, parseBody("Vamos juntos."), ctx).length > 0);
    const side = sideHtml(conv, ctx);
    assert.match(side, /Confiança hoje/);
    assert.match(side, /60 · /);
    assert.equal(side.includes("Depois do jogo"), Boolean(fans));
  }
});

test("Base: save em lista ganha jovens semeados, goleiro e faixa estimada na ficha", async (t) => {
  const AppCore = await import("../script/core/appCore.js");
  const Render = await import("../script/ui/render.js");
  await StorageMod.clearAll();
  const run = async (seed, baseYear = 2025) => {
    await StorageMod.createSlot("Base", "eu.json", "Clube");
    await StorageMod.saveCoachInfo({ careerSeed: seed, currentDate: (baseYear + 1) + "-05-31", calendarType: "eu" });
    await StorageMod.saveSquad(Array.from({ length: 9 }, (_, i) => ({
      id: i + 1, name: "Atleta " + i, ovr: 70, age: 24, aptitude: ["MC"], number: i + 1,
    })));
    assert.equal(await AppCore.initSystem(), true);
    await AppCore.advanceSeason({ showModal: false, league: { baseYear, startMonth: 7, gender: "female" } });
    const promoted = (await StorageMod.getSquad()).filter((p) => p.academyPotential);
    assert.equal(promoted.length, 3);
    assert.equal(promoted.filter((p) => p.aptitude[0] === "GOL").length, 2, "fornada garante 2 goleiros no elenco");
    assert.equal(new Set((await StorageMod.getSquad()).map((p) => p.number)).size, 12);
    for (const p of promoted) {
      assert.ok(p.age >= 16 && p.age <= 19 && p.contractMonths === 36);
      const [min, max] = p.academyPotential;
      assert.ok(p.baseOvr < min && min < p.academyPotentialOvr && p.academyPotentialOvr < max && max <= 99);
    }
    const [mail] = await StorageMod.getInbox();
    assert.equal(mail.savedDate, "31/05/" + (baseYear + 1), "data da virada é a data atual do jogo, não o início da temporada");
    assert.match(mail.longDesc, /potencial estimado \d+–\d+ OVR/);
    return promoted;
  };
  const weak = await run(3);
  assert.deepEqual(await run(3), weak, "mesma carreira e temporada repetem a fornada");
  const strongDifferentSeed = await run(1);
  const strongNextSeason = await run(3, 2026);
  const growth = (p) => p.academyPotentialOvr - p.baseOvr;
  assert.ok(weak.every((p) => growth(p) >= 7 && growth(p) <= 11));
  for (const intake of [strongDifferentSeed, strongNextSeason]) {
    assert.ok(intake.every((p) => growth(p) >= 19 && growth(p) <= 23));
    assert.ok(Math.min(...intake.map(growth)) > Math.max(...weak.map(growth)));
  }

  const ids = ["detailAttributeBars", "detailSellBtn", "detailReleaseBtn", "detailRenewBtn", "detailMarketStatusSelect"];
  for (const id of ids) mockDom.byId.set(id, createMockElement("div", id));
  t.after(() => ids.forEach((id) => mockDom.byId.delete(id)));
  const youth = AppCore.squad.find((p) => p.academyPotential);
  await Render.renderPlayerDetail(youth.id);
  const detail = mockDom.byId.get("playerDetailView").innerHTML;
  assert.match(detail, /Potencial estimado \(base\) <strong[^>]*>\d+–\d+ OVR<\/strong>/);

  // Ficha enriquecida: posições, condição, forma recente e temporada só com dado do save.
  Object.assign(youth, {
    aptitude: [youth.aptitude[0], "MC", "VOL"], foot: "Canhoto", fitness: 64, matchStatus: "injury", injuryGames: 2,
    yellowCards: 2, ratingHistory: [6.5, 7.2, 8.1], matchesPlayed: 3, goals: 1, assists: 2, tackles: 4, lastMatchRating: 8.1,
    compStats: { league: { matches: 2, goals: 1, assists: 1, sumRatings: 13.8, yellowCards: 1, redCards: 0, cleanSheets: 1 }, cup: { matches: 1, goals: 0, assists: 1, sumRatings: 8.1, yellowCards: 1, redCards: 1 } },
  });
  await Render.renderPlayerDetail(youth.id);
  const rich = mockDom.byId.get("playerDetailView").innerHTML;
  const txt = rich.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  assert.match(rich, /Secundárias<\/label><span class="pc-pos">MC<\/span> <span class="pc-pos">VOL<\/span>/);
  assert.match(txt, /Pé Canhoto/);
  assert.match(txt, /Lesionado · fora por 2 jogo\(s\)/);
  assert.match(txt, /Energia \(64%\)/);
  // A etiqueta de forma mostra o que entra no OVR (FORM_OVR_DELTAS), não forma × 1,5.
  for (const [form, shown] of [[-2, "-5,0"], [-1, "-2,5"], [1, "+1,0"], [2, "+2,0"]]) {
    youth.form = form;
    await Render.renderPlayerDetail(youth.id);
    assert.ok(mockDom.byId.get("playerDetailView").innerHTML.includes(`(${shown})</span>`), `forma ${form}`);
  }
  youth.form = 0;
  assert.match(txt, /2\/3 · pendurado/);
  assert.equal((rich.match(/id="detailRecentForm"[\s\S]*?pc-note/g) || []).length, 1);
  assert.deepEqual([...rich.matchAll(/title="Nota na Partida: ([\d,]+)"/g)].map((m) => m[1]), ["6,5", "7,2", "8,1"]);
  assert.match(txt, /3 Jogos 1 Gols Marcados 2 Assistências/);
  assert.match(txt, /2 Amarelos 1 Vermelhos 1 Sem sofrer gol 8,1 Última nota/, "goleiro: jogos sem sofrer gol no lugar de desarmes");
  assert.match(txt, /Liga 2 1 1 6,9 1 0 Copa 1 0 1 8,1 1 1/);
  assert.doesNotMatch(rich, /detailRadarChart|detailStatsNumbers/, "atributos uma vez só: sem radar nem números repetidos");
  const order = ["detailCondition", "detailAttributeBars", "detailSeasonStats", "detailSpecificSkills"].map((id) => rich.indexOf(`id="${id}"`));
  assert.ok(order.every((i, k) => i > (order[k - 1] ?? -1)), "Posição e Condição no topo, atributos abaixo, temporada e habilidades específicas na coluna central");
  for (const areaCls of ["pd-area-condition", "pd-area-attrs", "pd-area-season", "pd-area-skills", "pd-area-contract", "pd-area-manage"]) {
    assert.ok(rich.includes(areaCls), `ficha individual deve incluir classe ${areaCls}`);
  }
  const viewsCss = fs.readFileSync(path.resolve(__dirname, "../css/views.css"), "utf8");
  assert.match(viewsCss, /\.player-detail-grid\s*\{[^}]*grid-template-areas:[^}]*"condition season contract"[^}]*"attrs\s+skills manage"/s);
  assert.doesNotMatch(rich, /class="spec-meta-bar"/, "ficha individual não duplica barra meta dentro de habilidades específicas");
  const { renderDetailedSkillsGrid } = await import(pathToFileURL(path.resolve(__dirname, "../script/ui/cardComponents.js")).href);
  assert.match(renderDetailedSkillsGrid({ ...youth, aptitude: ["CA"] }), /class="spec-meta-bar"/, "renderDetailedSkillsGrid padrão (Mercado) mantém barra meta");
  assert.equal(AppCore.formatAcademyPotential({ academyPotential: [70, 82] }), "70–82 OVR");
});

test("Base: teto de seis preserva o elenco mínimo e repõe o goleiro após aposentadorias em massa", async () => {
  const AppCore = await import("../script/core/appCore.js");
  await StorageMod.clearAll();
  await StorageMod.createSlot("Reposição", "br.json", "Clube");
  await StorageMod.saveCoachInfo({ careerSeed: 17, currentDate: "2026-12-15", calendarType: "br" });
  const positions = ["LE", "ZE", "ZD", "LD", "VOL", "MC", "MEI", "PE", "CA", "PD", "CA", "GOL"];
  await StorageMod.saveSquad(positions.map((pos, i) => ({
    id: i + 1, name: "Atleta " + i, ovr: 74, age: i ? 42 : 27, aptitude: [pos], number: i + 1,
    ...(i ? { retiresAfterSeason: 2026 } : {}),
  })));
  assert.equal(await AppCore.initSystem(), true);
  await AppCore.advanceSeason({ showModal: false, league: { baseYear: 2026, startMonth: 0 } });

  const roster = await StorageMod.getSquad();
  const intake = roster.filter((p) => p.academyPotential);
  const emergency = roster.filter((p) => p.contractMonths === 12);
  assert.equal(roster.length, 11);
  assert.equal(intake.length, 6);
  assert.equal(emergency.length, 4);
  assert.ok(emergency.every((p) => p.age >= 24 && p.age <= 29 && !p.academyPotential));
  assert.deepEqual(intake.map((p) => p.aptitude[0]).sort(), ["GOL", "GOL", "LD", "VOL", "ZD", "ZE"]);
  assert.equal(roster.filter((p) => p.aptitude[0] === "GOL").length, 2, "fornada garante 2 goleiros no elenco");
  assert.deepEqual(roster.filter((p) => p.id <= 12).map((p) => p.id), [1]);
  assert.equal(new Set(roster.map((p) => p.number)).size, 11);
  const rolloverInbox = await StorageMod.getInbox();
  assert.ok(rolloverInbox.some((msg) => msg.id === "emergency-signings-2027"));
  assert.equal(rolloverInbox.find((msg) => msg.id === "emergency-signings-2027").savedDate, "15/12/2026", "emergenciais usam a data atual do jogo na virada");
  assert.equal(rolloverInbox.find((msg) => msg.id === "academy-intake-2027").savedDate, "15/12/2026", "base usa a data atual do jogo na virada");
});

test("Base: teto de potencial limita o OVR no treino (trainPlayer)", async () => {
  const { trainPlayer } = await import("../script/core/training.js");
  const youth = {
    id: 99, name: "Jovem Teto", age: 18, ovr: 73, baseOvr: 73, rating: 73,
    aptitude: ["MC"], nationality: "Brazil", academyPotential: [70, 74],
    stats: { vel: 73, fin: 73, pas: 73, dri: 73, def: 73, fis: 73, sta: 73 },
    matchesPlayed: 10, avgRating: 7.2, trainingXp: {},
  };
  let upgrades = 0;
  for (let day = 1; day <= 30; day++) {
    upgrades += trainPlayer(youth, "fisico", [youth], { dateKey: "2027-01-" + String(day).padStart(2, "0") }).length;
  }
  assert.ok(upgrades > 0, "treino precisa ter evoluído atributos no período");
  assert.ok(youth.baseOvr <= 74, `OVR ${youth.baseOvr} passou do teto 74`);
});

test("Base: teto de potencial limita o OVR na evolução de temporada", async () => {
  const AppCore = await import("../script/core/appCore.js");
  await StorageMod.clearAll();
  await StorageMod.createSlot("TetoEvolucao", "br.json", "Clube");
  await StorageMod.saveCoachInfo({ careerSeed: 7, currentDate: "2026-12-15", calendarType: "br" });
  const others = ["GOL", "GOL", "ZE", "ZD", "LE", "LD", "VOL", "MEI", "PE", "CA", "PD"].map((pos, i) => ({
    id: i + 2, name: "Atleta " + i, ovr: 70, age: 25, aptitude: [pos], number: i + 2, nationality: "Brazil",
  }));
  await StorageMod.saveSquad([
    {
      id: 1, name: "Jovem Teto", ovr: 73, baseOvr: 73, age: 18, aptitude: ["MC"], number: 1, nationality: "Brazil",
      academyPotential: [70, 74], academyPotentialOvr: 72,
      stats: { vel: 73, fin: 73, pas: 73, dri: 73, def: 73, fis: 73, sta: 73 },
    },
    ...others,
  ]);
  assert.equal(await AppCore.initSystem(), true);
  await AppCore.advanceSeason({ showModal: false, league: { baseYear: 2026, startMonth: 0 } });
  const youth = (await StorageMod.getSquad()).find((p) => p.id === 1);
  assert.ok(Math.max(...Object.values(youth.stats)) > 73, "evolução da temporada precisa ter mexido nos atributos");
  assert.equal(youth.baseOvr, 74, `OVR ${youth.baseOvr} devia parar no teto 74`);
});

test("Base: OVR inicial da fornada deriva do top 11 do clube", async () => {
  const AppCore = await import("../script/core/appCore.js");
  await StorageMod.clearAll();
  await StorageMod.createSlot("Top11", "br.json", "Clube");
  await StorageMod.saveCoachInfo({ careerSeed: 11, currentDate: "2026-12-15", calendarType: "br" });
  const positions = ["GOL", "GOL", "ZE", "ZD", "LE", "LD", "VOL", "MC", "MEI", "PE", "CA", "PD", "SA", "ZE", "ZD", "MC", "MEI", "PE", "CA", "PD"];
  await StorageMod.saveSquad(positions.map((pos, i) => ({
    id: i + 1, name: "Atleta " + i, ovr: i < 11 ? 95 : 40, age: 25, aptitude: [pos], number: i + 1, nationality: "Brazil",
  })));
  assert.equal(await AppCore.initSystem(), true);
  await AppCore.advanceSeason({ showModal: false, league: { baseYear: 2026, startMonth: 0 } });
  const promoted = (await StorageMod.getSquad()).filter((p) => p.academyPotential);
  assert.equal(promoted.length, 3);
  // Média do elenco inteiro (70,25) daria teto de OVR ~68; o top 11 (95) mira 78.
  assert.ok(promoted.every((p) => p.baseOvr >= 70), `fornada fraca demais: ${promoted.map((p) => p.baseOvr)}`);
});

test("Base: jovem promovido herda o país do clube, não o do aposentado", async () => {
  const AppCore = await import("../script/core/appCore.js");
  await StorageMod.clearAll();
  await StorageMod.createSlot("PaisClube", "br.json", "Clube");
  await StorageMod.saveCoachInfo({ careerSeed: 5, currentDate: "2026-12-15", calendarType: "br" });
  const positions = ["GOL", "GOL", "ZE", "ZD", "LE", "LD", "VOL", "MC", "MEI", "PE", "CA", "PD"];
  await StorageMod.saveSquad(positions.map((pos, i) => ({
    id: i + 1, name: "Atleta " + i, ovr: 75, age: i === 11 ? 42 : 25, aptitude: [pos], number: i + 1,
    nationality: i === 11 ? "Argentina" : "Brazil",
    ...(i === 11 ? { retiresAfterSeason: 2026 } : {}),
  })));
  assert.equal(await AppCore.initSystem(), true);
  await AppCore.advanceSeason({
    showModal: false,
    league: { baseYear: 2026, startMonth: 0, divisions: [{ name: "Brasileirão Série A", table: [{ isUser: true }] }] },
  });
  const promoted = (await StorageMod.getSquad()).filter((p) => p.academyPotential);
  assert.equal(promoted.length, 3);
  assert.ok(promoted.every((p) => p.nationality === "Brazil"), `nacionalidades: ${promoted.map((p) => p.nationality)}`);
});

test("Liga (C2): a barra superior segue a sub-aba Liga, Copa ou Continental", () => {
  const ids = ["leagueTitleDisplay", "leagueRoundBadge", "leaguePhaseBadge"];
  ids.forEach((id) => mockDom.byId.set(id, createMockElement("span", id)));
  let active = "subTabLeague";
  const origQs = globalThis.document.querySelector;
  globalThis.document.querySelector = (sel) =>
    sel === "#tournamentSubNav .league-sub-tab-btn.active" ? { id: active } : origQs?.(sel);
  const data = {
    seasonName: "2025/26",
    divisions: [{ name: "Bundesliga", table: [], rounds: [] }],
    cup: { name: "DFB-Pokal", currentPhaseIndex: 2, phaseNames: ["1ª Fase", "2ª Fase", "Oitavas (Ida)", "Oitavas (Volta)"] },
    continentalCup: { name: "Liga dos Campeões", currentPhaseIndex: 1, phaseNames: ["Fase de Grupos", "Fase de Grupos", "Fase de Grupos", "Final"] },
  };
  const bar = () => ({
    title: mockDom.byId.get("leagueTitleDisplay").innerHTML.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
    round: mockDom.byId.get("leagueRoundBadge").style.display,
    phase: mockDom.byId.get("leaguePhaseBadge").style.display === "none" ? null : mockDom.byId.get("leaguePhaseBadge").textContent,
  });
  try {
    LeagueRendererMod.renderCompetitionBar(data);
    assert.match(bar().title, /Bundesliga.* Temporada 2025\/26/);
    assert.equal(bar().phase, null);
    assert.equal(bar().round, "");
    active = "subTabCup";
    LeagueRendererMod.renderCompetitionBar(data);
    assert.match(bar().title, /DFB-Pokal.* Temporada 2025\/26/);
    assert.equal(bar().phase, "Oitavas, ida");
    assert.equal(bar().round, "none", "Rodada X de Y da liga some na Copa");
    active = "subTabContinental";
    LeagueRendererMod.renderCompetitionBar(data);
    assert.match(bar().title, /Temporada 2025\/26/);
    assert.doesNotMatch(bar().title, /Bundesliga|Pokal/);
    assert.equal(bar().phase, "Fase de grupos, jogo 2 de 3");
    active = "subTabLeague";
    LeagueRendererMod.renderCompetitionBar(data);
    assert.match(bar().title, /Bundesliga/);
    assert.equal(bar().phase, null);
  } finally {
    globalThis.document.querySelector = origQs;
  }
});

test("OVR em metais e nota no esquema do Sofascore: uma função para cada faixa, só tokens", async () => {
  const G = await import(pathToFileURL(path.resolve(__dirname, "../script/ui/uiGraphics.js")).href);
  const Cards = await import(pathToFileURL(path.resolve(__dirname, "../script/ui/cardComponents.js")).href);
  const bands = [91, 90, 89.5, 89, 85, 80, 79.6, 79, 75, 74.4, 40].map((o) => `${o}:${G.getOvrBand(o)}`);
  assert.deepEqual(bands, [
    "91:blue", "90:blue", "89.5:blue", "89:gold", "85:gold", "80:gold",
    "79.6:gold", "79:silver", "75:silver", "74.4:bronze", "40:bronze",
  ]);
  for (const [ovr, token] of [[91, "--ovr-blue"], [84, "--ovr-gold"], [77, "--ovr-silver"], [70, "--ovr-bronze"]]) {
    assert.match(Cards.renderOvrBadge(ovr), new RegExp(`class="pc-ovr" style="background: var\\(${token}\\);"`));
  }
  const notes = [10, 9.96, 9.9, 7, 6.96, 6.9, 6.5, 6.44, 6, 5.9, 3].map((n) => `${n}:${G.getNoteBand(n)}`);
  assert.deepEqual(notes, [
    "10:blue", "9.96:blue", "9.9:green", "7:green", "6.96:green", "6.9:yellow",
    "6.5:yellow", "6.44:orange", "6:orange", "5.9:red", "3:red",
  ]);
  assert.equal(G.getMatchNoteColor(7.2), "var(--perf-green)");
  assert.match(Cards.renderMatchNoteBadge(6.2), /background: var\(--perf-orange\)/);
  const base = fs.readFileSync(path.resolve(__dirname, "../css/base.css"), "utf8");
  for (const c of ["blue", "green", "yellow", "orange", "red"]) {
    assert.match(base, new RegExp(`--perf-${c}: #[0-9a-f]{6};`));
  }
  for (const c of ["blue", "gold", "silver", "bronze"]) {
    assert.match(base, new RegExp(`--ovr-${c}: #[0-9a-f]{6};`));
  }
  assert.doesNotMatch(base, /--ovr-(green|yellow|orange|red)/, "OVR sai do esquema da nota");
  // Nenhuma tela escolhe cor de nota por conta própria.
  for (const rel of ["script/ui/render.js", "script/league/leagueRenderer.js", "script/match/matchPostGame.js", "script/ui/uiTableView.js"]) {
    const src = fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");
    assert.doesNotMatch(src, /r >= 7 \?|val >= 8\.5/, `${rel} sem faixa de nota própria`);
  }
  const comp = fs.readFileSync(path.resolve(__dirname, "../css/components.css"), "utf8");
  const badge = comp.match(/\n\.pc-ovr \{([^}]*)\}/)[1];
  assert.match(badge, /border: none/);
  assert.match(badge, /box-shadow: none/);
  assert.match(badge, /border-radius: 4px/);
  assert.match(badge, /height: var\(--ovr-badge-h\)/);
  assert.doesNotMatch(comp.match(/\n\.pc-ovr-lg \{([^}]*)\}/)[1], /box-shadow/, "selo grande também sem sombra");
});

test("Posições em ordem de exibição (C4): goleiro primeiro, CA por último, numa cópia", async () => {
  const Cards = await import(pathToFileURL(path.resolve(__dirname, "../script/ui/cardComponents.js")).href);
  const Core = await import(pathToFileURL(path.resolve(__dirname, "../script/core/appCore.js")).href);
  const motor = [...Core.ALL_POSITIONS];
  const lista = ["CA", "MC", "ZAG", "GL", "PD", "LE", "VOL", "GOL", "XYZ"].map((pos, i) => ({ pos, i }));
  const antes = lista.map((x) => x.pos).join(",");
  const exib = Cards.sortByDisplayPosition(lista, (x) => x.pos);
  assert.notEqual(exib, lista, "devolve uma cópia");
  assert.equal(lista.map((x) => x.pos).join(","), antes, "a lista original não muda");
  assert.deepEqual(exib.map((x) => x.pos), ["GL", "GOL", "ZAG", "LE", "VOL", "MC", "PD", "CA", "XYZ"]);
  assert.equal(Cards.displayPositionIndex("GOL"), 0);
  assert.equal(Cards.displayPositionIndex("CA"), Cards.DISPLAY_POSITION_ORDER.length - 1);
  assert.deepEqual(Core.ALL_POSITIONS, motor, "o array do motor não foi tocado");
});

test("PNG da Prancheta: cores de color-mix viram rgba na cópia do html2canvas", async () => {
  const P = await import(pathToFileURL(path.resolve(__dirname, "../script/ui/pngExport.js")).href);
  assert.equal(P.srgbColorToRgba("color(srgb 0 0.5 1)"), "rgba(0, 128, 255, 1)");
  assert.equal(P.srgbColorToRgba("color(srgb 1 1 1 / 0.25)"), "rgba(255, 255, 255, 0.25)");
  assert.equal(
    P.srgbColorToRgba("rgb(0, 0, 0) 0px 2px 6px, color(srgb 0.1 0.2 0.3 / 50%) 0px 0px 4px"),
    "rgb(0, 0, 0) 0px 2px 6px, rgba(26, 51, 77, 0.5) 0px 0px 4px",
  );
  assert.equal(P.srgbColorToRgba("rgb(1, 2, 3)"), "rgb(1, 2, 3)");
  const events = fs.readFileSync(path.resolve(__dirname, "../script/ui/uiEvents.js"), "utf8");
  assert.match(events, /exportPitchPng\(/, "o botão PNG passa pela exportação com conversão de cor");
});

test("Pós-jogo: MVP é idêntico entre tela dedicada, notícia do Inbox e histórico (inclusive quando é adversário)", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  await StorageMod.createSlot("PosJogoMVP", "vasco.json", "Vasco da Gama");
  await StorageMod.saveCoachInfo({
    name: "Teste MVP",
    teamName: "Vasco da Gama",
    teamFile: "vascodagama.json",
    currentDate: "2026-01-10",
    budget: 20000000,
    calendarType: "br",
    archivedNews: [],
  });
  const extraEls = {
    postMatchView: createMockElement("div", "postMatchView"),
    postMatchBand: createMockElement("div", "postMatchBand"),
    postMatchBody: createMockElement("div", "postMatchBody"),
    postMatchConfirmBtn: createMockElement("button", "postMatchConfirmBtn"),
  };
  const origGet = globalThis.document.getElementById;
  const origFrag = globalThis.document.createDocumentFragment;
  globalThis.document.getElementById = (id) => extraEls[id] || origGet(id);
  globalThis.document.createDocumentFragment = () => createMockElement("#document-fragment");
  let recordedMvp = null;
  const userSquad = [
    { id: 1, name: "Léo Jardim", aptitude: ["GOL"], status: "titular", ovr: 78 },
    { id: 2, name: "Vegetti", aptitude: ["CA"], status: "titular", ovr: 78 },
  ];
  const oppPlayers = [
    { id: 91, name: "Artilheiro Rival", aptitude: ["CA"], ovr: 80 },
  ];
  try {
    const postPromise = MatchPostGameMod.handleMatchPostGame({
      competitionName: "Brasileirão Série A",
      homeScore: 0,
      awayScore: 3,
      matchInfo: { home: "Vasco da Gama", away: "Rival FC" },
      currentOpponent: { name: "Rival FC", ovr: 78 },
      homePlayedIds: new Set([1, 2]),
      homeScorersIds: [],
      homeCards: [],
      homeScorers: [],
      awayScorers: ["Artilheiro Rival", "Artilheiro Rival", "Artilheiro Rival"],
      homeAssists: [],
      awayAssists: [],
      leagueData: null,
      currentMatchDate: "2026-01-10",
      homeInjuriesList: [],
      homeFitnessTracker: {},
      homeAssistsIds: [],
      homeTacklesIds: [],
      isLeagueMatch: false,
      isCupMatch: false,
      isContinentalMatch: false,
      awayActivePlayers: oppPlayers,
      closeSimulationView: () => {},
      squad: userSquad,
      applyMatchResults: async () => {},
      registerMatchResult: async (_h, _a, _hs, _as, opts) => {
        recordedMvp = opts.mvp;
      },
      liveRatings: { 1: 5.5, 2: 6.0 },
      ratingsFinalized: true,
      matchSeed: 12345,
      matchEvents: {},
    });
    for (let i = 0; i < 40 && typeof extraEls.postMatchConfirmBtn.onclick !== "function"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(typeof extraEls.postMatchConfirmBtn.onclick, "function", "botão confirmar ligado");
    extraEls.postMatchConfirmBtn.onclick();
    await postPromise;
    const inbox = await StorageMod.getInbox();
    const msg = inbox.find((m) => m.type === "match-result");
    assert.equal(recordedMvp, "Artilheiro Rival", "histórico registra o rival como MVP");
    assert.ok(msg && msg.desc.includes("MVP: Artilheiro Rival"), `inbox desc divergente: ${msg?.desc}`);
    assert.ok(msg.longDesc.includes("<strong>MVP:</strong> Artilheiro Rival"), `inbox longDesc divergente: ${msg.longDesc}`);
    assert.ok(extraEls.postMatchBody.innerHTML.includes("Artilheiro Rival"), "tela pós-jogo exibe o mesmo MVP");
    assert.match(extraEls.postMatchBody.innerHTML, /MVP<\/span><b>Artilheiro Rival<\/b>/);
    await new Promise((r) => setTimeout(r, 30));
  } finally {
    globalThis.document.getElementById = origGet;
    if (origFrag === undefined) delete globalThis.document.createDocumentFragment;
    else globalThis.document.createDocumentFragment = origFrag;
  }
});

test("Pós-jogo: posições exibidas nas notas preservam as posições táticas do pré-jogo", async () => {
  mockIdb.setFail(false);
  await StorageMod.clearAll();
  await StorageMod.createSlot("PosJogoPos", "vasco.json", "Vasco da Gama");
  await StorageMod.saveCoachInfo({
    name: "Teste Pos",
    teamName: "Vasco da Gama",
    teamFile: "vascodagama.json",
    currentDate: "2026-01-12",
    budget: 20000000,
    calendarType: "br",
    archivedNews: [],
  });
  const extraEls = {
    postMatchView: createMockElement("div", "postMatchView"),
    postMatchBand: createMockElement("div", "postMatchBand"),
    postMatchBody: createMockElement("div", "postMatchBody"),
    postMatchConfirmBtn: createMockElement("button", "postMatchConfirmBtn"),
  };
  const origGet = globalThis.document.getElementById;
  const origFrag = globalThis.document.createDocumentFragment;
  globalThis.document.getElementById = (id) => extraEls[id] || origGet(id);
  globalThis.document.createDocumentFragment = () => createMockElement("#document-fragment");
  try {
    const postPromise = MatchPostGameMod.handleMatchPostGame({
      competitionName: "Brasileirão Série A",
      homeScore: 1,
      awayScore: 1,
      matchInfo: { home: "Vasco da Gama", away: "Rival FC" },
      currentOpponent: { name: "Rival FC", ovr: 78 },
      homePlayedIds: new Set([1]),
      homeScorersIds: [],
      homeCards: [],
      homeScorers: [],
      awayScorers: [],
      homeAssists: [],
      awayAssists: [],
      leagueData: null,
      currentMatchDate: "2026-01-12",
      homeInjuriesList: [],
      homeFitnessTracker: {},
      homeAssistsIds: [],
      homeTacklesIds: [],
      isLeagueMatch: false,
      isCupMatch: false,
      isContinentalMatch: false,
      awayActivePlayers: [{ id: 91, name: "Meia Rival", aptitude: ["MEI"], ovr: 79 }],
      homePlayedPos: { 1: "PE" },
      awayPlayedPos: { "Meia Rival": "MD" },
      closeSimulationView: () => {},
      squad: [{ id: 1, name: "Meia Vasco", aptitude: ["MEI"], status: "titular", ovr: 78 }],
      applyMatchResults: async () => {},
      registerMatchResult: async () => {},
      liveRatings: { 1: 7.0 },
      ratingsFinalized: true,
      matchSeed: 777,
      matchEvents: {},
    });
    for (let i = 0; i < 40 && typeof extraEls.postMatchConfirmBtn.onclick !== "function"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const html = extraEls.postMatchBody.innerHTML;
    assert.match(html, /class="mx-pp">PE<\/span><span class="mx-pn">Meia Vasco/, "usuário mantém slot PE do pré-jogo");
    assert.match(html, /class="mx-pp">MD<\/span><span class="mx-pn">Meia Rival/, "adversário mantém slot MD do pré-jogo");
    extraEls.postMatchConfirmBtn.onclick();
    await postPromise;
    await new Promise((r) => setTimeout(r, 30));
  } finally {
    globalThis.document.getElementById = origGet;
    if (origFrag === undefined) delete globalThis.document.createDocumentFragment;
    else globalThis.document.createDocumentFragment = origFrag;
  }
});

test("Decimais em pt-BR: vírgula nas notas do histórico e xG com duas casas no pós-jogo", () => {
  assert.equal(
    MatchPostGameMod.formatPostGameStats(
      { homePossession: 55, homeShots: 10, awayShots: 5, homeXG: 1.5, awayXG: 0 },
      true,
    ),
    "Posse 55% x 45% | Chutes 10 x 5 | xG 1,50 x 0,00",
  );
  const renderSrc = fs.readFileSync(path.resolve(__dirname, "../script/ui/render.js"), "utf8");
  assert.doesNotMatch(renderSrc, /ratingHistory\.join\(/, "ratingHistory não deve exibir ponto decimal cru");
  const syncSrc = fs.readFileSync(path.resolve(__dirname, "../script/core/squadSync.js"), "utf8");
  assert.doesNotMatch(syncSrc, /realRating\.toFixed\(2\)\s*→/, "nota de log de sync deve usar vírgula decimal");
});

test("UI sem emojis: index.html, css/ e módulos fora de simCore não contêm emojis pictográficos", () => {
  const root = path.resolve(__dirname, "..");
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = path.join(dir, e.name);
      return e.isDirectory() ? walk(full) : [full];
    });
  const files = [
    path.join(root, "index.html"),
    ...walk(path.join(root, "css")).filter((f) => f.endsWith(".css")),
    ...walk(path.join(root, "script")).filter((f) => f.endsWith(".js") && !f.endsWith("simCore.js")),
  ];
  const emojiRe = /\p{Extended_Pictographic}/u;
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(src, emojiRe, `emoji encontrado em ${path.relative(root, file)}`);
  }
});

test("Pós-jogo: duas colunas de notas usam a mesma escala (dense simétrico e fonte fixa)", async () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../css/matchScreens.css"), "utf8");
  const denseRule = css.match(/\.mx-notes\.dense\s+\.mx-pr\s*\{([^}]*)\}/);
  assert.ok(denseRule, "regra .mx-notes.dense .mx-pr existe");
  assert.doesNotMatch(denseRule[1], /font-size\s*:/, ".mx-notes.dense .mx-pr não deve diminuir font-size");

  mockIdb.setFail(false);
  await StorageMod.clearAll();
  await StorageMod.createSlot("PosJogoDense", "vasco.json", "Vasco da Gama");
  await StorageMod.saveCoachInfo({
    name: "Teste Dense",
    teamName: "Vasco da Gama",
    teamFile: "vascodagama.json",
    currentDate: "2026-01-12",
    budget: 20000000,
    calendarType: "br",
    archivedNews: [],
  });
  const extraEls = {
    postMatchView: createMockElement("div", "postMatchView"),
    postMatchBand: createMockElement("div", "postMatchBand"),
    postMatchBody: createMockElement("div", "postMatchBody"),
    postMatchConfirmBtn: createMockElement("button", "postMatchConfirmBtn"),
  };
  const origGet = globalThis.document.getElementById;
  const origFrag = globalThis.document.createDocumentFragment;
  globalThis.document.getElementById = (id) => extraEls[id] || origGet(id);
  globalThis.document.createDocumentFragment = () => createMockElement("#document-fragment");
  try {
    const homeSquad = Array.from({ length: 16 }, (_, i) => ({
      id: i + 1,
      name: `Vasco ${i + 1}`,
      aptitude: [i === 0 ? "GOL" : "MC"],
      status: i < 11 ? "titular" : "reserva",
      ovr: 76,
    }));
    const awaySquad = Array.from({ length: 11 }, (_, i) => ({
      id: 100 + i,
      name: `Rival ${i + 1}`,
      aptitude: [i === 0 ? "GOL" : "MC"],
      ovr: 75,
    }));
    const liveRatings = Object.fromEntries(homeSquad.map((p) => [p.id, 6.5]));
    const postPromise = MatchPostGameMod.handleMatchPostGame({
      competitionName: "Brasileirão Série A",
      homeScore: 2,
      awayScore: 0,
      matchInfo: { home: "Vasco da Gama", away: "Rival FC" },
      currentOpponent: { name: "Rival FC", ovr: 75 },
      homePlayedIds: new Set(homeSquad.map((p) => p.id)),
      homeScorersIds: [],
      homeCards: [],
      homeScorers: [],
      awayScorers: [],
      homeAssists: [],
      awayAssists: [],
      leagueData: null,
      currentMatchDate: "2026-01-12",
      homeInjuriesList: [],
      homeFitnessTracker: {},
      homeAssistsIds: [],
      homeTacklesIds: [],
      isLeagueMatch: false,
      isCupMatch: false,
      isContinentalMatch: false,
      awayActivePlayers: awaySquad,
      closeSimulationView: () => {},
      squad: homeSquad,
      applyMatchResults: async () => {},
      registerMatchResult: async () => {},
      liveRatings,
      ratingsFinalized: true,
      matchSeed: 999,
      matchEvents: {},
    });
    for (let i = 0; i < 40 && typeof extraEls.postMatchConfirmBtn.onclick !== "function"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const html = extraEls.postMatchBody.innerHTML;
    const denseCols = html.match(/class="mx-box mx-notes dense"/g) || [];
    assert.equal(denseCols.length, 2, "ambas as colunas de notas recebem .dense quando um lado passa de 13");
    extraEls.postMatchConfirmBtn.onclick();
    await postPromise;
    await new Promise((r) => setTimeout(r, 30));
  } finally {
    globalThis.document.getElementById = origGet;
    if (origFrag === undefined) delete globalThis.document.createDocumentFragment;
    else globalThis.document.createDocumentFragment = origFrag;
  }
});

test("Calendário: descanso mínimo de 3 dias entre jogos (inclusive meio de semana consecutivo e save legado)", async () => {
  const Cal = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/fifaCalendar.js")).href
  );
  const { parseGameDate } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appUtils.js")).href
  );
  // Qualquer offset e qualquer competição respeita >= 3 dias.
  for (let offset = 0; offset <= 6; offset++) {
    for (const comp of ["league", "cup", "continental"]) {
      const coach = { weekDayOffset: offset };
      const step = Cal.advanceAfterMatch(coach, comp);
      assert.ok(step.days >= 3, `offset=${offset} comp=${comp} deu apenas ${step.days} dia(s)`);
    }
  }
  // Dois meios de semana seguidos + liga: 3, 4, 7 (nunca 3, 3, 1).
  const seqCoach = { weekDayOffset: 0 };
  assert.deepEqual(Cal.advanceAfterMatch(seqCoach, "cup"), { days: 3, newWeek: false });
  assert.deepEqual(Cal.advanceAfterMatch(seqCoach, "continental"), { days: 4, newWeek: true });
  assert.deepEqual(Cal.advanceAfterMatch(seqCoach, "league"), { days: 7, newWeek: true });
  // Save legado preso em weekDayOffset=6.
  const legacyCoach = { weekDayOffset: 6 };
  assert.equal(Cal.advanceAfterMatch(legacyCoach, "league").days, 4);

  mockIdb.setFail(false);
  await StorageMod.clearAll();
  const vasco = realTeamsList.find(
    (t) => t.name.toLowerCase().includes("vasco") && t.league === "Brasileirão Série A",
  );
  await StorageMod.createSlot("Descanso3Dias", vasco.file, vasco.name);
  await StorageMod.setCurrentTeamFile(vasco.file);
  await LeagueCoreMod.autoInitLeague();
  const ld = await StorageMod.getLeagueData();
  const coach = { currentDate: "2026-01-01", weekDayOffset: 0, calendarType: "br" };
  const schedule = LeagueCoreMod.buildUserSeasonSchedule(ld, vasco.file, coach);
  assert.ok(schedule.length >= 38);
  for (let i = 1; i < schedule.length; i++) {
    const prev = parseGameDate(schedule[i - 1].dateISO);
    const cur = parseGameDate(schedule[i].dateISO);
    const diffDays = Math.round((cur - prev) / 86400000);
    assert.ok(
      diffDays >= 3,
      `intervalo curto entre ${schedule[i - 1].dateISO} (${schedule[i - 1].type}) e ${schedule[i].dateISO} (${schedule[i].type}): ${diffDays} dia(s)`,
    );
  }
  assert.ok(schedule.every((s) => s.dateISO.startsWith("2026-")), "temporada brasileira continua em 2026");
});

test("Calendário do Painel: exibe selos C (Casa) e F (Fora) nas células com jogo", async () => {
  const { calendarHtml } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/ui/painel.js")).href
  );
  const res = calendarHtml({
    currentDate: "2026-02-05",
    calendarType: "br",
    nextKey: "league-1",
    schedule: [
      {
        key: "league-0",
        type: "league",
        compName: "Brasileirão Série A",
        title: "Rodada 1",
        year: 2026,
        month: 1,
        day: 1,
        isHome: true,
        homeName: "Vasco da Gama",
        awayName: "Mirassol",
        opponentName: "Mirassol",
        played: true,
        match: { homeScore: 2, awayScore: 1 },
      },
      {
        key: "league-1",
        type: "league",
        compName: "Brasileirão Série A",
        title: "Rodada 2",
        year: 2026,
        month: 1,
        day: 5,
        isHome: false,
        homeName: "Grêmio",
        awayName: "Vasco da Gama",
        opponentName: "Grêmio",
        played: false,
        match: {},
      },
    ],
  });
  assert.match(res.html, /<span class="vn hm" aria-label="Em casa">C<\/span>/);
  assert.match(res.html, /<span class="vn aw" aria-label="Fora de casa">F<\/span>/);
  assert.match(res.html, /<span class="sc">2×1<\/span><span class="vn hm"/);
});

test("Elenco: coluna Jogos aparece e ordena corretamente, com habilidades específicas diferenciando jogadores", async () => {
  const { getTopSpecificSkills, getPlayerArchetype, renderSpecificSkillPills } = await import(
    pathToFileURL(path.resolve(__dirname, "../script/ui/cardComponents.js")).href
  );
  const vasco = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../data/teams/vascodagama.json"), "utf8"),
  ).squad;
  const colidio = vasco.find((p) => p.name === "Facundo Colidio");
  const david = vasco.find((p) => p.name === "David");
  const gomez = vasco.find((p) => p.name === "Andrés Gómez");
  const adson = vasco.find((p) => p.name === "Adson");
  assert.ok(colidio && david && gomez && adson, "atacantes do Vasco encontrados");
  const sig = (p) => `${getPlayerArchetype(p)}|${getTopSpecificSkills(p, 3).skills.map((s) => s.key).join(",")}`;
  assert.notEqual(sig(colidio), sig(david), "Colidio e David devem ter perfis diferenciados");
  assert.notEqual(sig(gomez), sig(adson), "Andrés Gómez e Adson devem ter perfis diferenciados");

  const emojiRe = /\p{Extended_Pictographic}/u;
  const pillsHtml = renderSpecificSkillPills(colidio, { limit: 3, showArchetype: true, showWeakFoot: true, compact: true });
  assert.doesNotMatch(pillsHtml, emojiRe, "renderSpecificSkillPills não deve conter emojis");
  assert.ok(getTopSpecificSkills(colidio, 3).weakFoot >= 1);

  const indexHtml = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
  assert.match(indexHtml, /data-sort="matches"[^>]*>Jogos/);

  const tableMod = await import(
    pathToFileURL(path.resolve(__dirname, "../script/ui/uiTableView.js")).href
  );
  const appCore = await import(
    pathToFileURL(path.resolve(__dirname, "../script/core/appCore.js")).href
  );
  appCore.squad.length = 0;
  appCore.squad.push(
    { ...colidio, matchesPlayed: 3, group: "principal" },
    { ...david, matchesPlayed: 9, group: "principal" },
  );
  const tbody = mockDom.byId.get("rosterTableBody");
  const origFrag = globalThis.document.createDocumentFragment;
  const origAppend = tbody.appendChild;
  globalThis.document.createDocumentFragment = () => createMockElement("#document-fragment");
  tbody.appendChild = (ch) => {
    if (ch?.tagName === "#DOCUMENT-FRAGMENT") {
      tbody.children.push(...ch.children);
      return ch;
    }
    return origAppend.call(tbody, ch);
  };
  try {
    tableMod.setTableGroupTab("principal");
    tableMod.initTableEvents();
    tableMod.renderTable();
    // Artilheiro sai dos gols do elenco principal; sem gol, traço e nada para abrir.
    const scorer = () => mockDom.byId.get("squadHighlights").children.findLast((c) => c.innerHTML.includes("Artilheiro"));
    assert.match(scorer().innerHTML, /highlight-card-name">—<[\s\S]*highlight-card-val">—</);
    assert.notEqual(typeof scorer().onclick, "function", "sem gol, o card não é clicável");
    const goalsOf = [[0, 2], [1, 5]];
    goalsOf.forEach(([i, g]) => { appCore.squad[i].goals = g; });
    appCore.squad.push({ ...colidio, id: "time-b", name: "Garoto do B", group: "B", goals: 9 });
    tableMod.renderHighlights();
    assert.ok(scorer().innerHTML.includes(appCore.squad[1].name) && scorer().innerHTML.includes('val">5<'));
    appCore.squad.pop();
    const rowsHtml = tbody.children.map((r) => r.innerHTML).join("\n");
    assert.match(rowsHtml, />3<\/td>/);
    assert.match(rowsHtml, />9<\/td>/);
    // Habilidades ficam só no perfil; Grupo tem só o botão, sem etiqueta repetindo a aba.
    assert.doesNotMatch(rowsHtml, /spec-archetype|spec-pill|TIME B</);
    assert.doesNotMatch(indexHtml, /data-sort="playstyle"/);
    const cells = tbody.children[0].innerHTML.match(/<td/g).length;
    const thead = indexHtml.slice(0, indexHtml.indexOf('id="rosterTableBody"'));
    assert.equal(cells, thead.slice(thead.lastIndexOf("<thead")).match(/<th[ >]/g).length, "uma célula por coluna");
    assert.match(rowsHtml, /group-toggle-btn[^>]*title="Descer para o Time B"/);
    assert.doesNotMatch(rowsHtml, emojiRe, "linhas do elenco sem emojis");
  } finally {
    tbody.appendChild = origAppend;
    if (origFrag === undefined) delete globalThis.document.createDocumentFragment;
    else globalThis.document.createDocumentFragment = origFrag;
  }
});

test("Habilidades específicas: grade detalhada usa 2x2 simétrico e 1 coluna para goleiro", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../css/components.css"), "utf8");
  assert.match(
    css,
    /\.spec-detail-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s,
  );
  assert.match(
    css,
    /\.spec-detail-grid\.is-gk\s*\{[^}]*grid-template-columns:\s*1fr/s,
  );
});

test("Inbox: um destaque só, com o melhor OVR na mesma mensagem", async () => {
  const AppCore = await import("../script/core/appCore.js");
  const Render = await import("../script/ui/render.js");
  const saved = [...AppCore.squad];
  const base = { aptitude: ["MC"], matchStatus: "normal", fitness: 100, age: 25 };
  const spotlight = async () =>
    (await Render.getNewsList({ currentDate: "2026-03-10", calendarType: "br" }, true)).filter((n) => /^(performance-top$|star-)/.test(n.id));
  try {
    AppCore.squad.splice(0, AppCore.squad.length,
      { ...base, id: 1, name: "Craque", ovr: 90, baseOvr: 90 },
      { ...base, id: 2, name: "Regular", ovr: 74, baseOvr: 74 });
    let list = await spotlight();
    assert.deepEqual(list.map((n) => n.id), ["star-1"], "sem notas, o destaque é o melhor OVR");
    AppCore.squad[1].ratingHistory = [8.2, 7.9];
    list = await spotlight();
    assert.deepEqual(list.map((n) => n.id), ["performance-top"]);
    assert.match(list[0].title, /Regular/);
    assert.match(list[0].longDesc, /Melhor OVR do elenco: <strong>Craque<\/strong> \(90\)/);
  } finally {
    AppCore.squad.splice(0, AppCore.squad.length, ...saved);
  }
});
