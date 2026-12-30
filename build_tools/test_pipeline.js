const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");

const {
  CANONICAL_HEADERS,
  mapEaPlayerToCsvRow,
  extractTeamsFromFiltersPayload,
  fetchEaFiltersTeamMap,
  buildTeamNameMap,
  fetchAllEaPlayers,
  normalizeExternalCsvText,
  serializeCanonicalCsv,
} = require("./fetch_ea_ratings.js");
const { parseCSVLine, buildColumnIndex, generateFromCsv } = require("./gerador.js");
const { buildDbRow } = require("../database/migrate_db.js");
const { runFullUpdate } = require("./update_all.js");
const {
  resolveCanonicalTeamName,
  backfillMissingTeamsFromEspn,
} = require("./backfill_espn_teams.js");
const {
  organizeSouthAmericanLeagues,
  fetchBrasileiraoRowsFromEspn,
  mergeBrasileiraoIntoRows,
} = require("./organize_south_america.js");

function rowToRecord(row) {
  const rec = {};
  CANONICAL_HEADERS.forEach((h, i) => {
    rec[h] = row[i];
  });
  return rec;
}

test("mapEaPlayerToCsvRow mapeia jogador de linha, goleiro e jogadora feminina", () => {
  const outfieldRow = mapEaPlayerToCsvRow(
    {
      id: 231747,
      rank: 1,
      commonName: "Kylian Mbappé",
      overallRating: 91,
      position: { shortLabel: "ST" },
      alternatePositions: [{ shortLabel: "LW" }, { shortLabel: "LM" }],
      preferredFoot: 1,
      weakFootAbility: 4,
      skillMoves: 5,
      height: 182,
      weight: 75,
      birthdate: "1998-12-20",
      nationality: { label: "France" },
      leagueName: "LALIGA EA SPORTS",
      team: { label: "Real Madrid" },
      gender: { id: 0, label: "Men" },
      playerAbilities: [
        { label: "Quick Step", type: { id: "playStylePlus", label: "PlayStyle+" } },
        { label: "Finesse Shot", type: { id: "playStyle", label: "PlayStyle" } },
      ],
      stats: {
        pac: { value: 97 },
        sho: { value: 90 },
        pas: { value: 80 },
        dri: { value: 92 },
        def: { value: 36 },
        phy: { value: 78 },
        acceleration: { value: 97 },
        sprintSpeed: { value: 97 },
        finishing: { value: 94 },
        defensiveAwareness: { value: 26 },
        freeKickAccuracy: { value: 69 },
        stamina: { value: 88 },
      },
    },
    0,
  );

  assert.equal(outfieldRow.length, CANONICAL_HEADERS.length);
  const outfield = rowToRecord(outfieldRow);
  assert.equal(outfield.Name, "Kylian Mbappé");
  assert.equal(outfield.OVR, 91);
  assert.equal(outfield.Position, "ST");
  assert.equal(outfield["Alternative positions"], "LW, LM");
  assert.equal(outfield["Preferred foot"], "Right");
  assert.equal(outfield.Height, `182cm / 6'0"`);
  assert.equal(outfield.Weight, "75kg / 165lb");
  assert.ok(Number(outfield.Age) >= 26);
  assert.equal(outfield["Def Awareness"], 26);
  assert.equal(outfield["Free Kick Accuracy"], 69);
  assert.equal(outfield["play style"], "Quick Step+, Finesse Shot");
  assert.equal(outfield["GK Diving"], "");
  assert.equal(outfield.Gender, "M");

  const gkRow = mapEaPlayerToCsvRow(
    {
      id: 192119,
      rank: 16,
      firstName: "Thibaut",
      lastName: "Courtois",
      overallRating: 89,
      position: { shortLabel: "GK" },
      preferredFoot: "Left",
      age: 34,
      nationality: { label: "Belgium" },
      leagueName: "LALIGA EA SPORTS",
      team: { label: "Real Madrid" },
      stats: [
        { name: "gkDiving", value: 85 },
        { name: "gkHandling", value: 89 },
        { name: "gkKicking", value: 76 },
        { name: "gkPositioning", value: 88 },
        { name: "gkReflexes", value: 90 },
        { name: "sprintSpeed", value: 52 },
      ],
    },
    1,
  );
  const gk = rowToRecord(gkRow);
  assert.equal(gk.Name, "Thibaut Courtois");
  assert.equal(gk.Position, "GK");
  assert.equal(gk["Preferred foot"], "Left");
  assert.equal(gk["GK Diving"], 85);
  assert.equal(gk["GK Handling"], 89);
  assert.equal(gk["GK Kicking"], 76);
  assert.equal(gk["GK Positioning"], 88);
  assert.equal(gk["GK Reflexes"], 90);
  assert.equal(gk.PAC, 85);
  assert.equal(gk.PHY, 88);

  const femaleRow = mapEaPlayerToCsvRow(
    {
      id: 264123,
      commonName: "Aitana Bonmatí",
      overallRating: 91,
      position: { shortLabel: "CM" },
      age: 28,
      nationality: { label: "Spain" },
      leagueName: "Liga F",
      team: { label: "FC Barcelona" },
      gender: { id: 1, label: "Women" },
      stats: { pac: 81, sho: 86, pas: 91, dri: 91, def: 77, phy: 75 },
    },
    2,
  );
  const fem = rowToRecord(femaleRow);
  assert.equal(fem.Gender, "F");
  assert.equal(fem.Team, "FC Barcelona");
});

test("normalizeExternalCsvText converte SoFIFA/Kaggle com ';' para formato canônico compatível com migrate_db", () => {
  const sofifaCsv = [
    "short_name;overall;player_positions;age;nationality_name;league_name;club_name;preferred_foot;pace;shooting;passing;dribbling;defending;physic;power_stamina;gender",
    '"Lamine, Yamal";89;"RW, RM";19;Spain;LALIGA EA SPORTS;FC Barcelona;Left;86;81;86;91;29;58;79;M',
    '"Alisson";89;"GK";33;Brazil;Premier League;Liverpool;Right;;;;;;80;32;M',
  ].join("\n");

  const rows = normalizeExternalCsvText(sofifaCsv);
  assert.equal(rows.length, 2);

  const canonicalText = serializeCanonicalCsv(rows);
  const lines = canonicalText.trim().split("\n");
  assert.equal(lines.length, 3);

  const headers = parseCSVLine(lines[0], ",");
  const cols = buildColumnIndex(headers);
  const firstParsed = parseCSVLine(lines[1], ",");
  const { record } = buildDbRow(firstParsed, cols);

  assert.equal(record.name, "Lamine, Yamal");
  assert.equal(record.ovr, 89);
  assert.equal(record.position, "RW");
  assert.equal(record.alt_positions, "RM");
  assert.equal(record.team, "FC Barcelona");
  assert.equal(record.pac, 86);
  assert.equal(record.stamina, 79);
});

test("fetchAllEaPlayers pagina, faz retry em HTTP 429, deduplica e explica erro TLS", async () => {
  let calls = 0;
  const mockFetch = async (url) => {
    calls++;
    if (calls === 1) {
      return { ok: false, status: 429, json: async () => ({}) };
    }
    if (url.includes("offset=0")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          totalItems: 3,
          items: [
            { id: 10, commonName: "Player A", overallRating: 90, position: { shortLabel: "ST" }, team: { label: "Club A" } },
            { id: 20, commonName: "Player B", overallRating: 88, position: { shortLabel: "CM" }, team: { label: "Club B" } },
          ],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        totalItems: 3,
        items: [
          { id: 20, commonName: "Player B", overallRating: 88, position: { shortLabel: "CM" }, team: { label: "Club B" } },
          { id: 30, commonName: "Player C", overallRating: 85, position: { shortLabel: "GK" }, team: { label: "Club C" } },
        ],
      }),
    };
  };

  const items = await fetchAllEaPlayers({
    limit: 2,
    delayMs: 1,
    retries: 2,
    fetchImpl: mockFetch,
  });

  assert.equal(calls, 3);
  assert.equal(items.length, 3);
  assert.deepEqual(
    items.map((p) => p.id),
    [10, 20, 30],
  );

  await assert.rejects(
    () =>
      fetchAllEaPlayers({
        delayMs: 1,
        retries: 1,
        fetchImpl: async () => {
          const err = new Error("fetch failed");
          err.cause = { code: "SELF_SIGNED_CERT_IN_CHAIN" };
          throw err;
        },
      }),
    /NODE_EXTRA_CA_CERTS|--use-system-ca/,
  );
});

test("runFullUpdate executa pipeline ponta a ponta, limpa órfãos e respeita dryRun", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "corner-update-test-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const csvPath = path.join(tmpDir, "all_players.csv");
  const teamsDir = path.join(tmpDir, "teams");
  const listPath = path.join(tmpDir, "teamsList.json");
  const dbPath = path.join(tmpDir, "players.db");

  fs.mkdirSync(teamsDir, { recursive: true });
  fs.writeFileSync(path.join(teamsDir, "oldclub.json"), JSON.stringify({ squad: [] }));
  fs.writeFileSync(
    listPath,
    JSON.stringify([{ name: "Old Club", file: "oldclub.json", league: "Old League", ovr: 70 }]),
  );

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      totalItems: 3,
      items: [
        {
          id: 1,
          commonName: "Alpha Striker",
          overallRating: 90,
          position: { shortLabel: "ST" },
          age: 24,
          nationality: { label: "Brazil" },
          leagueName: "Premier League",
          team: { label: "Nova FC" },
          gender: { id: 0, label: "Men" },
          stats: { pac: 91, sho: 90, pas: 80, dri: 89, def: 40, phy: 78 },
        },
        {
          id: 2,
          commonName: "Beta Keeper",
          overallRating: 85,
          position: { shortLabel: "GK" },
          age: 28,
          nationality: { label: "Spain" },
          leagueName: "Premier League",
          team: { label: "Nova FC" },
          gender: { id: 0, label: "Men" },
          stats: { gkDiving: 85, gkHandling: 86, gkKicking: 80, gkPositioning: 84, gkReflexes: 87 },
        },
        {
          id: 3,
          commonName: "Gamma Midfielder",
          overallRating: 88,
          position: { shortLabel: "CM" },
          age: 26,
          nationality: { label: "Spain" },
          leagueName: "Liga F",
          team: { label: "Nova FC" },
          gender: { id: 1, label: "Women" },
          stats: { pac: 80, sho: 82, pas: 89, dri: 88, def: 75, phy: 74 },
        },
      ],
    }),
  });

  const drySummary = await runFullUpdate({
    csvPath,
    outDir: teamsDir,
    listPath,
    dbPath,
    minPlayers: 1,
    delayMs: 1,
    dryRun: true,
    skipSqlite: true,
    fetchImpl: mockFetch,
  });

  assert.equal(drySummary.dryRun, true);
  assert.equal(drySummary.nextPlayersCount, 3);
  assert.equal(fs.existsSync(csvPath), false);
  assert.equal(fs.existsSync(path.join(teamsDir, "oldclub.json")), true);

  const summary = await runFullUpdate({
    csvPath,
    outDir: teamsDir,
    listPath,
    dbPath,
    minPlayers: 1,
    delayMs: 1,
    dryRun: false,
    skipSqlite: true,
    fetchImpl: mockFetch,
  });

  assert.equal(summary.nextPlayersCount, 3);
  assert.equal(summary.nextTeamsCount, 2);
  assert.deepEqual(summary.orphansRemoved, ["oldclub.json"]);
  assert.equal(fs.existsSync(csvPath), true);
  assert.equal(fs.existsSync(path.join(teamsDir, "oldclub.json")), false);

  const teamsList = JSON.parse(fs.readFileSync(listPath, "utf8"));
  assert.deepEqual(
    teamsList.map((entry) => entry.name),
    ["Nova FC", "Nova FC (Fem)"],
  );
});

test("nationalSquads.js mantém sintaxe ESM válida e suporta cabeçalhos EA, snake_case e Gender", async (t) => {
  const modPath = path.resolve(__dirname, "../script/international/nationalSquads.js");
  execFileSync(process.execPath, ["--check", modPath]);

  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = {
    idbKeyval: null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.fetch = async () => ({
    ok: true,
    text: async () =>
      [
        "short_name;overall;player_positions;age;nationality_name;league_name;club_name;preferred_foot;pace;shooting;passing;dribbling;defending;physic;power_stamina;gender",
        "Vini Test;90;LW, ST;26;Brazil;LALIGA EA SPORTS;Real Madrid;Right;95;84;81;91;29;69;84;M",
        "Marta Test;88;CAM;40;Brazil;NWSL;Orlando Pride;Left;78;86;88;89;40;68;75;F",
      ].join("\n"),
  });

  t.after(() => {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
  });

  const url = `${pathToFileURL(modPath).href}?t=${Date.now()}`;
  const { buildNationalPool, loadGlobalPlayerPool } = await import(url);
  const { Storage } = await import("../script/core/appStorage.js");

  const malePool = await loadGlobalPlayerPool(false);
  const femalePool = await loadGlobalPlayerPool(true);

  assert.equal(malePool.length, 1);
  assert.equal(malePool[0].name, "Vini Test");
  assert.equal(malePool[0].ovr, 90);
  assert.deepEqual(malePool[0].aptitude, ["PE", "CA"]);

  assert.equal(femalePool.length, 1);
  assert.equal(femalePool[0].name, "Marta Test");
  assert.equal(femalePool[0].foot, "Canhoto");

  assert.deepEqual((await buildNationalPool("BRA")).map((p) => p.name), ["Vini Test"]);
  await Storage.saveCoachInfo({ retiredPlayers: [{ name: "Vini Test", nationality: "Brasil" }] });
  try {
    assert.deepEqual(await buildNationalPool("BRA"), []);
    assert.equal((await buildNationalPool("BRA", [], true))[0].name, "Marta Test");
  } finally {
    await Storage.removeCoachInfo();
  }
});

test("fetchEaFiltersTeamMap e buildTeamNameMap recuperam clube vazio por team.id", async () => {
  const filtersMap = extractTeamsFromFiltersPayload({
    filters: {
      teams: [
        { id: 245, label: "Ajax" },
        { id: 247, name: "PSV" },
      ],
    },
  });
  assert.equal(filtersMap.get("245"), "Ajax");
  assert.equal(filtersMap.get("247"), "PSV");

  const fetchedMap = await fetchEaFiltersTeamMap({
    fetchImpl: async (url) => {
      assert.ok(url.includes("/filters?locale=en"));
      return {
        ok: true,
        status: 200,
        json: async () => ({ teams: [{ id: 246, label: "Feyenoord" }] }),
      };
    },
  });
  assert.equal(fetchedMap.get("246"), "Feyenoord");

  const items = [
    { id: 1, commonName: "Player Ajax", team: { id: 245, label: "" } },
    { id: 2, commonName: "Player AZ A", team: { id: 1906, label: "AZ" } },
    { id: 3, commonName: "Player AZ B", team: { id: 1906, label: "" } },
  ];
  const combined = buildTeamNameMap(items, filtersMap);

  const rowAjax = rowToRecord(mapEaPlayerToCsvRow(items[0], 0, { teamNameById: combined }));
  const rowAzB = rowToRecord(mapEaPlayerToCsvRow(items[2], 2, { teamNameById: combined }));
  assert.equal(rowAjax.Team, "Ajax");
  assert.equal(rowAzB.Team, "AZ");
});

test("leagueCatalog.js resolve LPF, Liga F Moeve, Brack Super League, Ceska Liga Žen e Liga Chile", async () => {
  const modPath = path.resolve(__dirname, "../script/core/leagueCatalog.js");
  execFileSync(process.execPath, ["--check", modPath]);
  const { getLeagueInfo } = await import(`${pathToFileURL(modPath).href}?t=${Date.now()}`);

  const lpf = getLeagueInfo("LPF");
  assert.equal(lpf.country, "Argentina");
  assert.equal(lpf.iso, "ar");
  assert.equal(lpf.gender, "male");

  const ligaF = getLeagueInfo("Liga F Moeve");
  assert.equal(ligaF.country, "Espanha");
  assert.equal(ligaF.iso, "es");
  assert.equal(ligaF.gender, "female");

  const swiss = getLeagueInfo("Brack Super League");
  assert.equal(swiss.country, "Suíça");
  assert.equal(swiss.iso, "ch");
  assert.equal(swiss.gender, "male");

  const czechFem = getLeagueInfo("Ceska Liga Žen");
  assert.equal(czechFem.country, "República Tcheca");
  assert.equal(czechFem.iso, "cz");
  assert.equal(czechFem.gender, "female");

  const chile = getLeagueInfo("Liga Chile");
  assert.equal(chile.country, "Chile");
  assert.equal(chile.iso, "cl");
  assert.equal(chile.gender, "male");
});

test("gerador.js classifica Ceska Liga Žen como feminino mesmo sem coluna Gender", (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "corner-fem-league-test-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const csvPath = path.join(tmpDir, "test.csv");
  const outDir = path.join(tmpDir, "teams");
  const listPath = path.join(tmpDir, "teamsList.json");
  fs.writeFileSync(
    csvPath,
    [
      "Name,OVR,Position,Age,Nation,League,Team",
      "Eva Test,82,CM,25,Czech Republic,Ceska Liga Žen,Slavia Praha",
    ].join("\n"),
    "utf8",
  );

  const res = generateFromCsv({
    teamQuery: "TODOS",
    csvPath,
    outDir,
    listPath,
    dryRun: false,
  });

  assert.equal(res.teamsGenerated, 1);
  assert.equal(res.entries[0].name, "Slavia Praha (Fem)");
});

test("resolveCanonicalTeamName preserva nomes conhecidos do jogo", () => {
  const known = new Set([
    "Ajax",
    "PSV",
    "Feyenoord",
    "AZ",
    "SS Juve Stabia",
    "CD Castellón",
    "R. Valladolid CF",
    "Manchester Utd",
    "Argentinos Jrs.",
  ]);
  assert.equal(
    resolveCanonicalTeamName({ displayName: "Ajax Amsterdam", shortDisplayName: "Ajax" }, known),
    "Ajax",
  );
  assert.equal(
    resolveCanonicalTeamName({ displayName: "PSV Eindhoven", shortDisplayName: "PSV" }, known),
    "PSV",
  );
  assert.equal(
    resolveCanonicalTeamName({ displayName: "AZ Alkmaar", shortDisplayName: "AZ Alkmaar" }, known),
    "AZ",
  );
  assert.equal(
    resolveCanonicalTeamName({ displayName: "Juve Stabia", shortDisplayName: "Juve Stabia" }, known),
    "SS Juve Stabia",
  );
  assert.equal(
    resolveCanonicalTeamName({ displayName: "Castellón", shortDisplayName: "Castellón" }, known),
    "CD Castellón",
  );
  assert.equal(
    resolveCanonicalTeamName({ displayName: "Real Valladolid", shortDisplayName: "Valladolid" }, known),
    "R. Valladolid CF",
  );
  assert.equal(
    resolveCanonicalTeamName({ displayName: "Manchester United", shortDisplayName: "Man United" }, known),
    "Manchester Utd",
  );
  assert.equal(
    resolveCanonicalTeamName({ displayName: "Argentinos Juniors", shortDisplayName: "Argentinos" }, known),
    "Argentinos Jrs.",
  );
  assert.equal(
    resolveCanonicalTeamName({ displayName: "Telstar", shortDisplayName: "Telstar" }, known),
    "Telstar",
  );
});

test("backfillMissingTeamsFromEspn preenche clubes vazios com segurança sem sobrescrever nem casar ambíguos", async () => {
  const headers = ["Name", "League", "Team"];
  const rows = [
    ["Ivan Perišić", "Eredivisie", ""],
    ["Jorrel Hato", "Eredivisie", ""],
    ["Davy Klaassen", "Eredivisie", "Clube Existente"],
    ["Lucas Bakker", "Eredivisie", ""],
    ["Sem Liga Desconhecida", "Liga Inventada", ""],
  ];

  const knownTeamsByLeague = new Map([["eredivisie", new Set(["Ajax", "PSV", "Feyenoord"])]]);

  const mockFetch = async (url) => {
    if (url.endsWith("/ned.1/teams?limit=100")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          sports: [
            {
              leagues: [
                {
                  teams: [
                    { team: { id: "139", displayName: "Ajax Amsterdam", shortDisplayName: "Ajax" } },
                    { team: { id: "148", displayName: "PSV Eindhoven", shortDisplayName: "PSV" } },
                    { team: { id: "142", displayName: "Feyenoord Rotterdam", shortDisplayName: "Feyenoord" } },
                  ],
                },
              ],
            },
          ],
        }),
      };
    }
    if (url.endsWith("/ned.1/teams/139/roster")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          athletes: [
            { fullName: "J. Hato" },
            { fullName: "Liam Bakker" },
          ],
        }),
      };
    }
    if (url.endsWith("/ned.1/teams/148/roster")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          athletes: [
            { items: [{ fullName: "Ivan Perisic" }, { fullName: "Luuk Bakker" }] },
          ],
        }),
      };
    }
    return { ok: false, status: 500, json: async () => ({}) };
  };

  const stats = await backfillMissingTeamsFromEspn({
    rows,
    headers,
    knownTeamsByLeague,
    fetchImpl: mockFetch,
  });

  assert.equal(stats.filledCount, 2);
  assert.equal(rows[0][2], "PSV");
  assert.equal(rows[1][2], "Ajax");
  assert.equal(rows[2][2], "Clube Existente");
  assert.equal(rows[3][2], "");
  assert.equal(rows[4][2], "");
});

test("runFullUpdate integra backfill ESPN quando API da EA retorna team: null", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "corner-espn-int-test-"));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const csvPath = path.join(tmpDir, "all_players.csv");
  const teamsDir = path.join(tmpDir, "teams");
  const listPath = path.join(tmpDir, "teamsList.json");
  const dbPath = path.join(tmpDir, "players.db");

  fs.mkdirSync(teamsDir, { recursive: true });
  fs.writeFileSync(
    path.join(teamsDir, "psv.json"),
    JSON.stringify({ matchInfo: { home: "PSV", tournament: "Eredivisie" }, squad: [] }),
  );

  const mockFetch = async (url) => {
    if (url.includes("drop-api.ea.com") && url.includes("/filters")) {
      return { ok: true, status: 200, json: async () => ({ teams: [] }) };
    }
    if (url.includes("drop-api.ea.com")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          totalItems: 1,
          items: [
            {
              id: 181458,
              commonName: "Ivan Perišić",
              overallRating: 81,
              position: { shortLabel: "LM" },
              age: 37,
              nationality: { label: "Croatia" },
              leagueName: "Eredivisie",
              team: null,
              stats: { pac: 75, sho: 79, pas: 82, dri: 81, def: 62, phy: 76 },
            },
          ],
        }),
      };
    }
    if (url.includes("/ned.1/teams?limit=100")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          sports: [{ leagues: [{ teams: [{ team: { id: "148", displayName: "PSV Eindhoven", shortDisplayName: "PSV" } }] }] }],
        }),
      };
    }
    if (url.includes("/ned.1/teams/148/roster")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ athletes: [{ fullName: "Ivan Perisic" }] }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const summary = await runFullUpdate({
    csvPath,
    outDir: teamsDir,
    listPath,
    dbPath,
    minPlayers: 1,
    delayMs: 1,
    skipSqlite: true,
    fetchImpl: mockFetch,
  });

  assert.equal(summary.espnBackfillResult.filledCount, 1);
  assert.equal(summary.emptyTeamCount, 0);
  assert.equal(summary.nextTeamsCount, 1);
  const teamsList = JSON.parse(fs.readFileSync(listPath, "utf8"));
  assert.equal(teamsList[0].name, "PSV");
});

test("organizeSouthAmericanLeagues separa clubes por país, mescla Riestra e desambigua Racing", () => {
  const headers = ["Name", "Team", "League", "Nation"];
  const rows = [
    ["J1", "Deportivo Riestra", "LPF", "Argentina"],
    ["J2", "Dep. Riestra", "LPF", "Argentina"],
    ["J3", "Racing Club", "LPF", "Argentina"],
    ["J4", "Racing Club", "Sudamericana", "Uruguay"],
    ["J5", "U. Católica", "Sudamericana", "Ecuador"],
    ["J6", "Uni. Católica", "Liga Chile", "Chile"],
    ["J7", "Clube Novo Bolivia", "Libertadores", "Bolivia"],
    ["J8", "Clube Novo Bolivia", "Libertadores", "Bolivia"],
  ];

  const stats = organizeSouthAmericanLeagues(rows, headers);

  assert.equal(stats.riestraMerged, 1);
  assert.equal(stats.racingDisambiguated, 1);
  assert.equal(rows[0][1], "Dep. Riestra");
  assert.equal(rows[2][1], "Racing Club");
  assert.equal(rows[2][2], "LPF");
  assert.equal(rows[3][1], "Racing de Montevideo");
  assert.equal(rows[3][2], "Liga Uruguay");
  assert.equal(rows[4][2], "Liga Ecuador");
  assert.equal(rows[5][2], "Liga Chile");
  assert.equal(rows[6][2], "Liga Bolivia");
});

test("fetchBrasileiraoRowsFromEspn enriquece CSV existente, gera stats e mergeBrasileiraoIntoRows é idempotente", async () => {
  const existingRow = CANONICAL_HEADERS.map(() => "");
  existingRow[CANONICAL_HEADERS.indexOf("Name")] = "Danilo Silva";
  existingRow[CANONICAL_HEADERS.indexOf("OVR")] = "81";
  existingRow[CANONICAL_HEADERS.indexOf("Age")] = "35";
  existingRow[CANONICAL_HEADERS.indexOf("PAC")] = "70";
  existingRow[CANONICAL_HEADERS.indexOf("Position")] = "CB";
  existingRow[CANONICAL_HEADERS.indexOf("Nation")] = "Brazil";
  existingRow[CANONICAL_HEADERS.indexOf("Team")] = "Juventus";
  existingRow[CANONICAL_HEADERS.indexOf("League")] = "Serie A Enilive";

  const mononymRow = CANONICAL_HEADERS.map(() => "");
  mononymRow[CANONICAL_HEADERS.indexOf("Name")] = "Pedro";
  mononymRow[CANONICAL_HEADERS.indexOf("OVR")] = "84";
  mononymRow[CANONICAL_HEADERS.indexOf("Age")] = "29";
  mononymRow[CANONICAL_HEADERS.indexOf("Position")] = "ST";
  mononymRow[CANONICAL_HEADERS.indexOf("Nation")] = "Brazil";
  mononymRow[CANONICAL_HEADERS.indexOf("Team")] = "Outro Clube";
  mononymRow[CANONICAL_HEADERS.indexOf("League")] = "Premier League";

  const emiGkRow = CANONICAL_HEADERS.map(() => "");
  emiGkRow[CANONICAL_HEADERS.indexOf("Name")] = "Emiliano Martínez";
  emiGkRow[CANONICAL_HEADERS.indexOf("OVR")] = "85";
  emiGkRow[CANONICAL_HEADERS.indexOf("Position")] = "GK";
  emiGkRow[CANONICAL_HEADERS.indexOf("Nation")] = "Argentina";
  emiGkRow[CANONICAL_HEADERS.indexOf("Team")] = "Aston Villa";
  emiGkRow[CANONICAL_HEADERS.indexOf("League")] = "Premier League";

  const sosaOlderRow = CANONICAL_HEADERS.map(() => "");
  sosaOlderRow[CANONICAL_HEADERS.indexOf("Name")] = "Santiago Sosa";
  sosaOlderRow[CANONICAL_HEADERS.indexOf("OVR")] = "76";
  sosaOlderRow[CANONICAL_HEADERS.indexOf("Age")] = "27";
  sosaOlderRow[CANONICAL_HEADERS.indexOf("Position")] = "CDM";
  sosaOlderRow[CANONICAL_HEADERS.indexOf("Nation")] = "Argentina";
  sosaOlderRow[CANONICAL_HEADERS.indexOf("Team")] = "Racing Club";
  sosaOlderRow[CANONICAL_HEADERS.indexOf("League")] = "LPF";

  const mockFetch = async (url) => {
    if (url.includes("/bra.1/teams?limit=100")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          sports: [{ leagues: [{ teams: [{ team: { id: "819", displayName: "Flamengo" } }] }] }],
        }),
      };
    }
    if (url.includes("/bra.1/teams/819/roster")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          athletes: [
            {
              fullName: "Agustín Rossi",
              age: 31,
              jersey: "1",
              citizenship: "Argentina",
              position: { abbreviation: "G" },
              statistics: { splits: { categories: [{ name: "general", stats: [{ name: "appearances", value: 30 }] }] } },
            },
            {
              fullName: "Danilo Silva",
              age: 35,
              jersey: "13",
              citizenship: "Brazil",
              position: { abbreviation: "D" },
            },
            {
              fullName: "Emiliano Martínez",
              age: 26,
              jersey: "32",
              citizenship: "Uruguay",
              position: { abbreviation: "M" },
            },
            {
              fullName: "Santiago Sosa",
              age: 21,
              jersey: "5",
              citizenship: "Argentina",
              position: { abbreviation: "M" },
            },
            {
              fullName: "Pedro",
              age: 29,
              jersey: "9",
              citizenship: "Brazil",
              position: { abbreviation: "F" },
              statistics: {
                splits: {
                  categories: [
                    { name: "general", stats: [{ name: "appearances", value: 28 }] },
                    { name: "offensive", stats: [{ name: "totalGoals", value: 15 }, { name: "goalAssists", value: 3 }] },
                  ],
                },
              },
            },
          ],
        }),
      };
    }
    if (url.includes("/bra.2/teams?limit=100")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          sports: [{ leagues: [{ teams: [{ team: { id: "9001", displayName: "Fortaleza" } }] }] }],
        }),
      };
    }
    if (url.includes("/bra.2/teams/9001/roster")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          athletes: [
            {
              fullName: "João Ricardo",
              age: 34,
              jersey: "1",
              citizenship: "Brazil",
              position: { displayName: "Goalkeeper", abbreviation: "G" },
              statistics: { splits: { categories: [{ name: "general", stats: [{ name: "appearances", value: 25 }] }] } },
            },
            {
              fullName: "Moisés Vieira",
              age: 27,
              jersey: "11",
              citizenship: "Brazil",
              position: { displayName: "Left Winger", abbreviation: "F" },
              statistics: {
                splits: {
                  categories: [
                    { name: "general", stats: [{ name: "appearances", value: 22 }] },
                    { name: "offensive", stats: [{ name: "totalGoals", value: 8 }, { name: "goalAssists", value: 5 }] },
                  ],
                },
              },
            },
          ],
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const br = await fetchBrasileiraoRowsFromEspn({
    existingRows: [existingRow, mononymRow, emiGkRow, sosaOlderRow],
    fetchImpl: mockFetch,
  });

  assert.equal(br.teamsFetched, 2);
  assert.equal(br.playersGenerated, 7);
  // Modo API-Native não cruza com a base EA FC por padrão
  assert.equal(br.matchedFromCsv, 0);
  assert.equal(br.byLeague["Brasileirão Série A"].teamsFetched, 1);
  assert.equal(br.byLeague["Brasileirão Série B"].teamsFetched, 1);

  const idxName = CANONICAL_HEADERS.indexOf("Name");
  const idxTeam = CANONICAL_HEADERS.indexOf("Team");
  const idxLeague = CANONICAL_HEADERS.indexOf("League");
  const idxPos = CANONICAL_HEADERS.indexOf("Position");
  const idxGkDiv = CANONICAL_HEADERS.indexOf("GK Diving");
  const idxOvr = CANONICAL_HEADERS.indexOf("OVR");

  const danilo = br.rows.find((r) => r[idxName] === "Danilo Silva" && r[idxTeam] === "Flamengo");
  const emiMid = br.rows.find((r) => r[idxName] === "Emiliano Martínez");
  const sosaYoung = br.rows.find((r) => r[idxName] === "Santiago Sosa");
  const rossi = br.rows.find((r) => r[idxName] === "Agustín Rossi");
  const pedro = br.rows.find((r) => r[idxName] === "Pedro");
  const joaoRicardo = br.rows.find((r) => r[idxName] === "João Ricardo");
  const moises = br.rows.find((r) => r[idxName] === "Moisés Vieira");

  assert.equal(danilo[idxTeam], "Flamengo");
  assert.equal(danilo[idxLeague], "Brasileirão Série A");
  assert.notEqual(danilo[idxOvr], "81");
  assert.equal(existingRow[idxTeam], "Juventus");

  // Monônimo ("Pedro") deve gerar OVR próprio via API sem herdar OVR 84 do CSV EA
  assert.notEqual(pedro[idxOvr], "84");

  // Uruguayan CM Emiliano Martínez must NOT match Argentine GK Emiliano Martínez (OVR 85)
  assert.equal(emiMid[idxPos], "CM");
  assert.notEqual(emiMid[idxOvr], "85");

  // 21yo Santiago Sosa must NOT inherit 27yo Santiago Sosa's Racing Club CDM 76 rating
  assert.equal(sosaYoung[idxPos], "CDM");
  assert.notEqual(sosaYoung[idxOvr], "76");

  assert.equal(rossi[idxPos], "GK");
  assert.ok(Number(rossi[idxGkDiv]) >= 72);
  assert.equal(pedro[idxPos], "ST");
  assert.equal(pedro[idxGkDiv], "");

  // Série B (bra.2)
  assert.equal(joaoRicardo[idxLeague], "Brasileirão Série B");
  assert.equal(joaoRicardo[idxPos], "GK");
  assert.equal(moises[idxLeague], "Brasileirão Série B");
  assert.equal(moises[idxPos], "LW");
  assert.ok(Number(moises[idxOvr]) >= 68 && Number(moises[idxOvr]) <= 74);

  const once = mergeBrasileiraoIntoRows([existingRow, mononymRow, emiGkRow, sosaOlderRow], br.rows);
  const twice = mergeBrasileiraoIntoRows(once, br.rows);
  assert.equal(once.length, 11);
  assert.equal(twice.length, 11);
});

test("leagueCatalog.js resolve todas as novas ligas sul-americanas e leagueCore.js mantém sintaxe válida", async () => {
  const catalogPath = path.resolve(__dirname, "../script/core/leagueCatalog.js");
  const corePath = path.resolve(__dirname, "../script/league/leagueCore.js");
  execFileSync(process.execPath, ["--check", catalogPath]);
  execFileSync(process.execPath, ["--check", corePath]);

  const { getLeagueInfo } = await import(`${pathToFileURL(catalogPath).href}?t=${Date.now()}`);
  const expected = [
    ["Liga Uruguay", "uy", "Uruguai"],
    ["Liga Peru", "pe", "Peru"],
    ["Liga Ecuador", "ec", "Equador"],
    ["Liga Paraguay", "py", "Paraguai"],
    ["Liga Bolivia", "bo", "Bolívia"],
    ["Liga Venezuela", "ve", "Venezuela"],
  ];
  for (const [key, iso, country] of expected) {
    const info = getLeagueInfo(key);
    assert.equal(info.iso, iso);
    assert.equal(info.country, country);
    assert.equal(info.gender, "male");
  }
});

test("squadSync.js matchPlayerRecord bloqueia os 8 falsos positivos do Vasco e mantém matches legítimos", async (t) => {
  const syncPath = path.resolve(__dirname, "../script/core/squadSync.js");
  execFileSync(process.execPath, ["--check", syncPath]);

  const prevWindow = globalThis.window;
  globalThis.window = {
    idbKeyval: null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  t.after(() => {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  });

  const { matchPlayerRecord } = await import(`${pathToFileURL(syncPath).href}?t=${Date.now()}`);

  const candidates = [
    { Name: "Bruno Guimarães", OVR: "86", Position: "CM", Age: "29", Nation: "Brazil", Team: "Newcastle Utd", League: "Premier League", Gender: "M" },
    { Name: "André", OVR: "74", Position: "CM", Age: "20", Nation: "Brazil", Team: "Corinthians", League: "Brasileirão Série A", Gender: "M" },
    { Name: "Benjamin André", OVR: "80", Position: "CDM", Age: "36", Nation: "France", Team: "LOSC Lille", League: "Ligue 1 McDonald's", Gender: "M" },
    { Name: "Estrella Merino Gonzalez", OVR: "72", Position: "RB", Age: "20", Nation: "Germany", Team: "Leverkusen", League: "GPFBL", Gender: "F" },
    { Name: "Riquelme", OVR: "77", Position: "LM", Age: "26", Nation: "Spain", Team: "Real Betis", League: "LALIGA EA SPORTS", Gender: "M" },
    { Name: "Pablo Campos", OVR: "69", Position: "GK", Age: "24", Nation: "Spain", Team: "Levante UD", League: "LALIGA EA SPORTS", Gender: "M" },
    { Name: "Marcão", OVR: "75", Position: "CB", Age: "30", Nation: "Brazil", Team: "Sevilla FC", League: "LALIGA EA SPORTS", Gender: "M" },
    { Name: "Miguel Carvalho", OVR: "67", Position: "CM", Age: "21", Nation: "Spain", Team: "Al Qadsiah", League: "ROSHN Saudi League", Gender: "M" },
    { Name: "Alex Bruno Da Costa Lima", OVR: "70", Position: "ST", Age: "25", Nation: "Brazil", Team: "Al Hazem", League: "ROSHN Saudi League", Gender: "M" },
    { Name: "Léo Jardim", OVR: "74", Position: "GK", Age: "31", Nation: "Brazil", Team: "Vasco da Gama", League: "Brasileirão Série A", Gender: "M" },
    { Name: "Bruno Fernandes", OVR: "87", Position: "CAM", Age: "32", Nation: "Portugal", Team: "Manchester Utd", League: "Premier League", Gender: "M" },
    { Name: "Vini Jr.", OVR: "89", Position: "LW", Age: "26", Nation: "Brazil", Team: "Real Madrid", League: "LALIGA EA SPORTS", Gender: "M" },
    { Name: "David", OVR: "78", Position: "LW", Age: "31", Nation: "Brazil", Team: "Outro Clube", League: "LALIGA EA SPORTS", Gender: "M" },
    { Name: "Lucas Paquetá", OVR: "80", Position: "CM", Age: "28", Nation: "Brazil", Team: "West Ham", League: "Premier League", Gender: "M" },
    { Name: "Lucas Silva", OVR: "72", Position: "CM", Age: "24", Nation: "Brazil", Team: "Clube A", League: "Liga Portugal", Gender: "M" },
    { Name: "Lucas Silva", OVR: "74", Position: "CM", Age: "25", Nation: "Brazil", Team: "Clube B", League: "Serie A Enilive", Gender: "M" },
  ];

  // 8 falsos positivos do save do Vasco + monônimo/homônimos incertos fora do clube
  assert.equal(matchPlayerRecord("Gustavo Guimarães", candidates, "Vasco da Gama", "MC", { nationality: "Brazil", age: 20, isFemale: false }), null);
  assert.equal(matchPlayerRecord("Bruno André", candidates, "Vasco da Gama", "ZE", { nationality: "Brazil", age: 19, isFemale: false }), null);
  assert.equal(matchPlayerRecord("Guilherme Estrella", candidates, "Vasco da Gama", "MC", { nationality: "Brazil", age: 21, isFemale: false }), null);
  assert.equal(matchPlayerRecord("Riquelme", candidates, "Vasco da Gama", "ZE", { nationality: "Brazil", age: 24, isFemale: false }), null);
  assert.equal(matchPlayerRecord("Pablo", candidates, "Vasco da Gama", "GOL", { nationality: "Brazil", age: 23, isFemale: false }), null);
  assert.equal(matchPlayerRecord("Marcão", candidates, "Vasco da Gama", "GOL", { nationality: "Brazil", age: 20, isFemale: false }), null);
  assert.equal(matchPlayerRecord("Matheus Carvalho", candidates, "Vasco da Gama", "MC", { nationality: "Brazil", age: 24, isFemale: false }), null);
  assert.equal(matchPlayerRecord("Alex Bruno", candidates, "Vasco da Gama", "CA", { nationality: "Brazil", age: 18, isFemale: false }), null);
  assert.equal(matchPlayerRecord("David", candidates, "Vasco da Gama", "CA", { nationality: "Brazil", age: 31, isFemale: false }), null);
  assert.equal(matchPlayerRecord("Lucas Silva", candidates, "Vasco da Gama", "MC", { nationality: "Brazil", age: 24, isFemale: false }), null);

  // Matches com certeza real
  assert.equal(matchPlayerRecord("Léo Jardim", candidates, "Vasco da Gama", "GOL", { nationality: "Brazil", age: 31, isFemale: false })?.Name, "Léo Jardim");
  assert.equal(matchPlayerRecord("B. Fernandes", candidates, "Manchester Utd", "MEI", { nationality: "Portugal", age: 32, isFemale: false })?.Name, "Bruno Fernandes");
  assert.equal(matchPlayerRecord("Vini Jr.", candidates, "Real Madrid", "PE", { nationality: "Brazil", age: 26, isFemale: false })?.Name, "Vini Jr.");
  assert.equal(matchPlayerRecord("Lucas Paquetá", candidates, "Flamengo", "MC", { nationality: "Brazil", age: 28, isFemale: false })?.Name, "Lucas Paquetá");
});

test("ESPN Brasileirão: elenco forte não fica com OVR cravado, pé e posições variam", () => {
  const SA = require("./organize_south_america.js");
  const mk = (i, extra = {}) => ({
    fullName: `Jogador Teste ${i}`,
    age: 22 + (i % 12),
    jersey: String(i + 1),
    position: { abbreviation: i < 3 ? "G" : i < 12 ? "D" : i < 22 ? "M" : "F" },
    statistics: {
      splits: {
        categories: [
          { name: "general", stats: [{ name: "appearances", value: 25 - (i % 20) }, { name: "subIns", value: i % 5 }] },
          { name: "offensive", stats: [{ name: "totalGoals", value: i % 7 }, { name: "goalAssists", value: i % 4 }] },
        ],
      },
    },
    ...extra,
  });
  const players = Array.from({ length: 30 }, (_, i) => mk(i));
  const ovrs = players.map((a) => SA.estimateOvrFromEspn(77, a, { minOvr: 60, maxOvr: 84 }));
  const counts = ovrs.reduce((m, o) => ((m[o] = (m[o] || 0) + 1), m), {});
  const mostRepeated = Math.max(...Object.values(counts));
  assert.ok(mostRepeated <= 7, `OVR mais repetido aparece ${mostRepeated} vezes: ${JSON.stringify(counts)}`);
  assert.ok(Math.max(...ovrs) <= 82, "teto acompanha a base do clube (77 + 5)");

  // Numeração brasileira: 3 e 4 são zagueiros, 6 é lateral-esquerdo, 2 é lateral-direito
  const pos = (jersey) => SA.inferEaPositionFromEspn({ jersey: String(jersey), position: { abbreviation: "D" } }).pos;
  assert.equal(pos(3), "CB");
  assert.equal(pos(4), "CB");
  assert.equal(pos(6), "LB");
  assert.equal(pos(2), "RB");

  const feet = players.map((a, i) => SA.inferPreferredFoot(i % 2 ? "LB" : "CM", a.fullName));
  assert.ok(feet.includes("Left") && feet.includes("Right"));
  assert.equal(SA.inferPreferredFoot("CB", "Léo Ortiz"), SA.inferPreferredFoot("CB", "Léo Ortiz"));

  const styles = SA.inferPlayStyles("CB", "Léo Ortiz");
  assert.ok(styles.length > 0 && !styles.includes("Meia Versátil"));
});

test("Posições: ESPN (setor) + TheSportsDB (detalhe/lado) resolvem os casos do Vasco sem correção manual", () => {
  const PE = require("./position_enrichment.js");
  // Paulo Henrique: ESPN diz defensor; TSDB diz "Right Winger" -> lateral-direito
  assert.equal(PE.resolvePosition({ pos: "CB" }, { strPosition: "Right Winger" }).pos, "RB");
  // Cuesta: ESPN chutou lateral pela camisa; TSDB diz zagueiro
  assert.equal(PE.resolvePosition({ pos: "LB" }, { strPosition: "Centre-Back" }).pos, "CB");
  // Piton: TSDB vaga ("Defender"), mas a descrição diz lateral-esquerdo
  assert.equal(
    PE.resolvePosition({ pos: "CB" }, { strPosition: "Defender", strDescriptionEN: "He plays as a left-back for Vasco." }).pos,
    "LB",
  );
  // Andrés Gómez: atacante, TSDB "Left Wing"
  assert.equal(PE.resolvePosition({ pos: "ST" }, { strPosition: "Left Wing" }).pos, "LW");
  // Adson/Rojas: atacantes que a TSDB chama de meia ofensivo -> ponta, lado equilibrado depois
  const adson = PE.resolvePosition({ pos: "ST" }, { strPosition: "Attacking Midfield" });
  assert.equal(adson.needsSide, "FWD");
  // Posição detalhada da própria ESPN é mantida
  // quando a fonte não tem nada do mesmo setor
  assert.equal(PE.resolvePosition({ pos: "RB", detailed: true }, { strPosition: "Defensive Midfield" }).pos, "RB");
  // Sem TheSportsDB, fica a ESPN
  assert.equal(PE.resolvePosition({ pos: "CM" }, null).pos, "CM");

  const entries = [
    { pos: "LW" },
    { pos: "LW", needsSide: "FWD", foot: "Right" },
    { pos: "LW", needsSide: "FWD", foot: "Left" },
  ];
  PE.balanceSides(entries);
  const lw = entries.filter((e) => e.pos === "LW").length;
  const rw = entries.filter((e) => e.pos === "RW").length;
  assert.ok(Math.abs(lw - rw) <= 1 && entries.every((e) => !e.needsSide), `pontas desequilibrados: ${lw} x ${rw}`);

  assert.equal(PE.matchTsdbPlayer("José Luis Rodríguez", [{ strPlayer: "Puma Rodríguez" }, { strPlayer: "Lucas Piton" }]).strPlayer, "Puma Rodríguez");
  assert.equal(PE.matchTsdbPlayer("Adson", [{ strPlayer: "Adson" }]).strPlayer, "Adson");
});

test("Posições: FotMob (positionIdsDesc) resolve os casos do Vasco sem correção manual", () => {
  const PE = require("./position_enrichment.js");
  const member = (id, name, desc, role = "defender_long") => ({ id, name, positionIdsDesc: desc, role: { key: role } });
  const next = {
    props: {
      pageProps: {
        fallback: {
          squad: [
            { title: "coach", members: [{ id: 1, name: "Técnico", positionIds: null, role: { key: "coach" } }] },
            {
              title: "defenders",
              members: [
                member(2, "Carlos Cuesta", "CB"),
                member(3, "Paulo Henrique", "RB"),
                member(4, "Lucas Piton", "LB"),
                member(5, "Robert Renan", "CB"),
                member(6, "Breno Sales", null),
                member(2, "Carlos Cuesta", undefined), // repetido sem posição não apaga a primeira
              ],
            },
            {
              title: "attackers",
              members: [
                member(7, "Andrés Gómez", "LW,RW", "attacker_long"),
                member(8, "Johan Rojas", "CAM,ST", "midfielder_long"),
                member(9, "Adson", "RW", "attacker_long"),
              ],
            },
          ],
        },
      },
    },
  };
  const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(next)}</script></html>`;
  const html2 = `<script id="__NEXT_DATA__">${JSON.stringify({ a: { id: 4, name: "Lucas Piton", positionId: 4 }, b: next })}</script>`;
  assert.deepEqual(PE.matchTsdbPlayer("Lucas Piton", PE.parseFotmobSquadHtml(html2)).positions, ["LB"]);
  const squad = PE.parseFotmobSquadHtml(html);
  assert.equal(squad.length, 8, "técnico fica de fora");
  const byName = (n) => PE.matchTsdbPlayer(n, squad);

  assert.equal(PE.resolvePosition({ pos: "LB" }, byName("Carlos Cuesta")).pos, "CB");
  assert.equal(PE.resolvePosition({ pos: "CB" }, byName("Paulo Henrique")).pos, "RB");
  assert.equal(PE.resolvePosition({ pos: "LB" }, byName("Lucas Piton")).pos, "LB");
  assert.equal(PE.resolvePosition({ pos: "ST" }, byName("Andrés Gómez")).pos, "LW");
  assert.equal(PE.resolvePosition({ pos: "ST" }, byName("Johan Rojas")).pos, "ST", "a ESPN confirmada pela fonte fica");
  assert.equal(PE.resolvePosition({ pos: "ST" }, byName("Adson")).pos, "RW");
  // "Robert" (ESPN) x "Robert Renan" (FotMob)
  assert.equal(byName("Robert").strPlayer, "Robert Renan");
  // Sem posição no FotMob: fica a ESPN
  assert.equal(PE.resolvePosition({ pos: "CB" }, byName("Breno Sales")).pos, "CB");

  // Lateral sem lado ("full-back") é equilibrado
  const fb = PE.resolvePosition({ pos: "CB" }, { positions: ["full-back"] });
  assert.equal(fb.needsSide, "DEF");
  const entries = [{ pos: "RB" }, { pos: fb.pos, needsSide: "DEF", foot: "Right" }];
  PE.balanceSides(entries);
  assert.equal(entries[1].pos, "LB");

  // Busca: só times de liga brasileira (evita o Athletic Bilbao para "Athletic")
  const search = [
    {
      suggestions: [
        { type: "team", id: "8315", name: "Athletic Club", leagueName: "LaLiga" },
        { type: "team", id: "1", name: "Athletic Club MG", leagueName: "Série B" },
      ],
    },
  ];
  assert.equal(PE.pickFotmobTeam(search, "Athletic").id, "1");
  assert.equal(PE.pickFotmobTeam([{ suggestions: [{ type: "team", id: "8315", name: "Athletic Club", leagueName: "LaLiga" }] }], "Athletic"), null);
  assert.deepEqual(PE.parseFotmobSquadHtml("<html>sem dados</html>"), []);
  // Estadual/Série C também valem; "Botafogo-SP" não vira o Botafogo do Rio
  assert.equal(PE.pickFotmobTeam([{ suggestions: [{ type: "team", id: "2", name: "Goiás", leagueName: "Goiano" }] }], "Goiás").id, "2");
  const bota = [{ suggestions: [
    { type: "team", id: "rj", name: "Botafogo", leagueName: "Série A" },
    { type: "team", id: "sp", name: "Botafogo SP", leagueName: "Paulista A1" },
  ] }];
  assert.equal(PE.pickFotmobTeam(bota, "Botafogo-SP").id, "sp");
  assert.equal(PE.pickFotmobTeam([bota[0].suggestions[0]].map((x) => ({ suggestions: [x] })), "Botafogo-SP"), null);
  assert.equal(
    PE.pickFotmobTeam([{ suggestions: [{ type: "team", id: "cap", name: "Athletico Paranaense", leagueName: "Série A" }] }], "Athletico-PR").id,
    "cap",
  );
  assert.ok(PE.fotmobSearchTerms("América Mineiro").includes("América-MG"));
  assert.ok(PE.fotmobSearchTerms("Red Bull Bragantino").includes("Bragantino"));
});

test("Cobertura de lados: todo elenco ganha LB, RB, LW e RW sem mudar a posição principal", () => {
  const PE = require("./position_enrichment.js");
  // Elenco sem lateral-direito e sem pontas (caso Palmeiras/Remo)
  const squad = [
    { name: "Lateral E", pos: "LB", alt: ["CB"], foot: "Left", ovr: 75 },
    { name: "Zagueiro Destro", pos: "CB", alt: [], foot: "Right", ovr: 78 },
    { name: "Zagueiro Canhoto", pos: "CB", alt: [], foot: "Left", ovr: 77 },
    { name: "Centroavante Canhoto", pos: "ST", alt: ["LW"], foot: "Left", ovr: 76 },
    { name: "Meia Destro", pos: "CAM", alt: ["CM"], foot: "Right", ovr: 79 },
    { name: "Volante", pos: "CDM", alt: ["CM"], foot: "Right", ovr: 74 },
  ];
  const before = squad.map((e) => e.pos);
  const added = PE.ensureWideCoverage(squad);
  assert.deepEqual(squad.map((e) => e.pos), before, "posição principal não muda");
  for (const role of PE.WIDE_ROLES) {
    assert.ok(squad.some((e) => e.pos === role || e.alt.includes(role)), `falta ${role}`);
  }
  // LW já vinha da fonte (alt do centroavante): não mexe
  assert.ok(!added.some((a) => a.role === "LW"));
  // RB: lateral-esquerdo não é destro, então vai o zagueiro destro
  assert.equal(added.find((a) => a.role === "RB").name, "Zagueiro Destro");
  // RW: sem ponta-esquerda livre, vai o meia/atacante destro
  assert.equal(added.find((a) => a.role === "RW").name, "Meia Destro");

  // Elenco completo: nada muda
  const full = [
    { name: "a", pos: "LB", alt: [] },
    { name: "b", pos: "RB", alt: [] },
    { name: "c", pos: "LW", alt: [] },
    { name: "d", pos: "RW", alt: [] },
  ];
  assert.deepEqual(PE.ensureWideCoverage(full), []);
});

test("Drible: todo atleta de data/teams tem detailedStats.dribbling, e o preenchimento não inventa", () => {
  const { run, findDribbling, withDribbling } = require("./fill_dribbling.js");
  const report = run({ write: false });
  assert.ok(report.players > 10000);
  assert.equal(report.already, report.players, "há atleta sem drible: rode node build_tools/fill_dribbling.js");
  const proof = { acceleration: 70, finishing: 70, shotPower: 70, vision: 70, crossing: 70, agility: 70, ballControl: 70, standingTackle: 70, strength: 70, jumping: 70, reactions: 70 };
  const player = { name: "Ana", detailedStats: { ...proof, finishing: 10, curve: 60, agility: 70 } };
  const rows = (...list) => new Map([["Ana", list]]);
  // Homônimo com outros números fica de fora; nota abaixo de 10 é gravada como 10 nos dois lados.
  assert.equal(findDribbling(player, rows({ ...proof, finishing: 4, dribbling: "81" }, { ...proof, dribbling: "55" })), 81);
  // Duas linhas iguais com dribles diferentes: não escolhe.
  assert.equal(findDribbling(player, rows({ ...proof, finishing: 4, dribbling: "81" }, { ...proof, finishing: 4, dribbling: "55" })), null);
  assert.deepEqual(Object.keys(withDribbling({ curve: 1, agility: 2 }, 3)), ["curve", "dribbling", "agility"]);
});
