const fs = require("fs");
const path = require("path");
const { generateFromCsv, parseCSVLine, buildColumnIndex } = require("./gerador.js");
const {
  DEFAULT_EA_ENDPOINT,
  fetchAllEaPlayers,
  fetchEaFiltersTeamMap,
  buildTeamNameMap,
  mapEaPlayerToCsvRow,
  normalizeExternalCsvText,
  writeCanonicalCsv,
  parseCliArgs,
  CANONICAL_HEADERS,
} = require("./fetch_ea_ratings.js");
const { migrateCsvToSqlite } = require("../database/migrate_db.js");
const {
  backfillMissingTeamsFromEspn,
  loadKnownTeamsByLeague,
} = require("./backfill_espn_teams.js");
const {
  organizeSouthAmericanLeagues,
  fetchBrasileiraoRowsFromEspn,
  mergeBrasileiraoIntoRows,
} = require("./organize_south_america.js");

const { writeMarketIndex } = require("./build_market_index.js");

function readCsvMetrics(csvPath) {
  if (!csvPath || !fs.existsSync(csvPath)) {
    return { playerCount: 0, topPlayers: [] };
  }
  const clean = fs
    .readFileSync(csvPath, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
  const lines = clean.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { playerCount: 0, topPlayers: [] };

  const first = lines[0];
  const sep = first.includes(";") ? ";" : first.includes("\t") ? "\t" : ",";
  const headers = parseCSVLine(first, sep);
  const cols = buildColumnIndex(headers);
  const topPlayers = [];

  for (let i = 1; i < Math.min(lines.length, 6); i++) {
    const row = parseCSVLine(lines[i], sep);
    topPlayers.push({
      name: cols.idxName !== -1 ? row[cols.idxName] : "",
      ovr: cols.idxOvr !== -1 ? row[cols.idxOvr] : "",
      team: cols.idxClub !== -1 ? row[cols.idxClub] : "",
      league: cols.idxLeague !== -1 ? row[cols.idxLeague] : "",
    });
  }

  return {
    playerCount: lines.length - 1,
    topPlayers,
  };
}

function readTeamsListCount(listPath) {
  if (!listPath || !fs.existsSync(listPath)) return 0;
  try {
    const parsed = JSON.parse(fs.readFileSync(listPath, "utf8"));
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

function extractTopPlayersFromRows(rows, limit = 5) {
  const idxName = CANONICAL_HEADERS.indexOf("Name");
  const idxOvr = CANONICAL_HEADERS.indexOf("OVR");
  const idxTeam = CANONICAL_HEADERS.indexOf("Team");
  const idxLeague = CANONICAL_HEADERS.indexOf("League");

  return rows.slice(0, limit).map((row) => ({
    name: row[idxName] || "",
    ovr: row[idxOvr] || "",
    team: row[idxTeam] || "",
    league: row[idxLeague] || "",
  }));
}

/**
 * Executa a pipeline completa de atualização:
 * 1) Coleta/normalização do CSV (opcional via skipFetch)
 * 2) Geração de data/teams/*.json + data/teamsList.json com limpeza de órfãos
 * 3) Migração para SQLite database/players.db
 */
async function runFullUpdate({
  source = "ea",
  input = "",
  endpoint = DEFAULT_EA_ENDPOINT,
  locale = "en",
  limit = 100,
  delayMs = 250,
  retries = 3,
  maxPages = Infinity,
  csvPath = path.join(__dirname, "../all_players.csv"),
  outDir = path.join(__dirname, "../data/teams"),
  listPath = path.join(__dirname, "../data/teamsList.json"),
  dbPath = path.join(__dirname, "../database/players.db"),
  minPlayers = 1000,
  backup = true,
  dryRun = false,
  skipFetch = false,
  keepOrphans = false,
  skipSqlite = false,
  strictSqlite = false,
  backfillEspn = undefined,
  organizeSouthAmerica = undefined,
  syncBrasileirao = undefined,
  fetchImpl = globalThis.fetch,
  onProgress = null,
} = {}) {
  const prevCsv = readCsvMetrics(csvPath);
  const prevTeamsCount = readTeamsListCount(listPath);
  const useEspnBackfill =
    backfillEspn !== undefined ? Boolean(backfillEspn) : !skipFetch;
  const useOrganizeSa =
    organizeSouthAmerica !== undefined ? Boolean(organizeSouthAmerica) : !skipFetch;
  const useSyncBrasileirao =
    syncBrasileirao !== undefined ? Boolean(syncBrasileirao) : !skipFetch;

  let fetchResult = null;
  let fetchedRows = null;
  let emptyTeamCount = 0;
  let emptyTeamSamples = [];
  let espnBackfillResult = null;
  let southAmericaResult = null;
  let brasileiraoResult = null;

  if (!skipFetch) {
    const src = String(source || "ea").toLowerCase();
    if (!["ea", "csv"].includes(src)) {
      throw new Error(`Fonte inválida "${source}". Use --source=ea ou --source=csv.`);
    }

    if (src === "csv") {
      if (!input) {
        throw new Error("Para --source=csv, informe --input=<caminho-ou-url>.");
      }
      let rawText;
      if (/^https?:\/\//i.test(input)) {
        if (typeof fetchImpl !== "function") {
          throw new Error("fetch indisponível para baixar CSV remoto.");
        }
        const res = await fetchImpl(input);
        if (!res.ok) throw new Error(`HTTP ${res.status} ao baixar CSV de ${input}`);
        rawText = await res.text();
      } else {
        const resolved = path.resolve(input);
        if (!fs.existsSync(resolved)) {
          throw new Error(`CSV de entrada não encontrado: ${resolved}`);
        }
        rawText = fs.readFileSync(resolved, "utf8");
      }
      fetchedRows = normalizeExternalCsvText(rawText);
    } else {
      const filtersTeamMap = await fetchEaFiltersTeamMap({
        endpoint,
        locale,
        delayMs,
        retries: 1,
        fetchImpl,
      });
      const players = await fetchAllEaPlayers({
        endpoint,
        locale,
        limit,
        delayMs,
        retries,
        maxPages,
        fetchImpl,
        onProgress,
      });
      const teamNameById = buildTeamNameMap(players, filtersTeamMap);
      const idxTeam = CANONICAL_HEADERS.indexOf("Team");
      const idxName = CANONICAL_HEADERS.indexOf("Name");
      const idxLeague = CANONICAL_HEADERS.indexOf("League");
      fetchedRows = players.map((p, idx) => mapEaPlayerToCsvRow(p, idx, { teamNameById }));

      const countBeforeBackfill = fetchedRows.filter((r) => !String(r[idxTeam] || "").trim()).length;
      if (useEspnBackfill && countBeforeBackfill > 0) {
        espnBackfillResult = await backfillMissingTeamsFromEspn({
          rows: fetchedRows,
          headers: CANONICAL_HEADERS,
          knownTeamsByLeague: loadKnownTeamsByLeague(outDir),
          fetchImpl,
        });
      }

      emptyTeamCount = 0;
      emptyTeamSamples = [];
      fetchedRows.forEach((row, idx) => {
        if (!String(row[idxTeam] || "").trim()) {
          emptyTeamCount++;
          if (emptyTeamSamples.length < 3) {
            const p = players[idx];
            emptyTeamSamples.push({
              id: p?.id,
              name: row[idxName],
              leagueName: row[idxLeague],
              team: p?.team ?? null,
              club: p?.club ?? null,
            });
          }
        }
      });
    }

    if (useOrganizeSa) {
      southAmericaResult = organizeSouthAmericanLeagues(fetchedRows, CANONICAL_HEADERS);
    }

    if (useSyncBrasileirao) {
      const br = await fetchBrasileiraoRowsFromEspn({
        existingRows: fetchedRows,
        headers: CANONICAL_HEADERS,
        fetchImpl,
      });
      brasileiraoResult = {
        teamsFetched: br.teamsFetched,
        playersGenerated: br.playersGenerated,
        matchedFromCsv: br.matchedFromCsv,
        byLeague: br.byLeague,
      };
      if (br.rows.length > 0) {
        fetchedRows = mergeBrasileiraoIntoRows(fetchedRows, br.rows, CANONICAL_HEADERS);
      }
    }

    fetchResult = writeCanonicalCsv({
      rows: fetchedRows,
      outPath: csvPath,
      backup,
      dryRun,
      minPlayers,
    });
  } else if (useEspnBackfill || useOrganizeSa || useSyncBrasileirao) {
    if (!fs.existsSync(csvPath)) {
      throw new Error(`CSV não encontrado para pós-processamento: ${csvPath}`);
    }
    fetchedRows = normalizeExternalCsvText(fs.readFileSync(csvPath, "utf8"));
    const idxTeam = CANONICAL_HEADERS.indexOf("Team");
    const idxName = CANONICAL_HEADERS.indexOf("Name");
    const idxLeague = CANONICAL_HEADERS.indexOf("League");

    if (useEspnBackfill) {
      espnBackfillResult = await backfillMissingTeamsFromEspn({
        rows: fetchedRows,
        headers: CANONICAL_HEADERS,
        knownTeamsByLeague: loadKnownTeamsByLeague(outDir),
        fetchImpl,
      });
      emptyTeamCount = 0;
      emptyTeamSamples = [];
      for (const row of fetchedRows) {
        if (!String(row[idxTeam] || "").trim()) {
          emptyTeamCount++;
          if (emptyTeamSamples.length < 3) {
            emptyTeamSamples.push({
              name: row[idxName],
              leagueName: row[idxLeague],
            });
          }
        }
      }
    }

    if (useOrganizeSa) {
      southAmericaResult = organizeSouthAmericanLeagues(fetchedRows, CANONICAL_HEADERS);
    }

    if (useSyncBrasileirao) {
      const br = await fetchBrasileiraoRowsFromEspn({
        existingRows: fetchedRows,
        headers: CANONICAL_HEADERS,
        fetchImpl,
      });
      brasileiraoResult = {
        teamsFetched: br.teamsFetched,
        playersGenerated: br.playersGenerated,
        matchedFromCsv: br.matchedFromCsv,
        byLeague: br.byLeague,
      };
      if (br.rows.length > 0) {
        fetchedRows = mergeBrasileiraoIntoRows(fetchedRows, br.rows, CANONICAL_HEADERS);
      }
    }

    const didChangeCsv =
      (espnBackfillResult && espnBackfillResult.filledCount > 0) ||
      (southAmericaResult &&
        (southAmericaResult.playersUpdated > 0 ||
          southAmericaResult.riestraMerged > 0 ||
          southAmericaResult.racingDisambiguated > 0)) ||
      (brasileiraoResult && brasileiraoResult.playersGenerated > 0);

    if (didChangeCsv) {
      fetchResult = writeCanonicalCsv({
        rows: fetchedRows,
        outPath: csvPath,
        backup,
        dryRun,
        minPlayers: 1,
      });
    }
  }

  let teamsResult;
  if (dryRun && !skipFetch) {
    teamsResult = {
      teamsGenerated: 0,
      totalTeamsInList: prevTeamsCount,
      orphansRemoved: [],
      simulatedWithoutDiskCsv: true,
      dryRun: true,
    };
  } else {
    teamsResult = generateFromCsv({
      teamQuery: "TODOS",
      csvPath,
      outDir,
      listPath,
      cleanOrphans: !keepOrphans,
      dryRun,
    });
    // Índice da tela de Mercado: só quando a base de verdade mudou (testes usam pasta temporária).
    if (!dryRun && path.resolve(outDir) === path.resolve(__dirname, "../data/teams")) writeMarketIndex();
  }

  let sqliteResult;
  if (dryRun) {
    sqliteResult = { status: "skipped", reason: "dry-run" };
  } else if (skipSqlite) {
    sqliteResult = { status: "skipped", reason: "skip-sqlite" };
  } else {
    try {
      const migrated = migrateCsvToSqlite({ csvPath, dbPath });
      sqliteResult = {
        status: "ok",
        inserted: migrated.inserted,
        dbPath: migrated.dbPath,
      };
    } catch (err) {
      const isMissingSqlite = /better-sqlite3/i.test(err.message);
      if (strictSqlite || !isMissingSqlite) {
        throw err;
      }
      sqliteResult = {
        status: "warning",
        reason: err.message,
      };
    }
  }

  const nextCsv =
    !skipFetch && dryRun && fetchedRows
      ? {
          playerCount: fetchedRows.length,
          topPlayers: extractTopPlayersFromRows(fetchedRows, 5),
        }
      : readCsvMetrics(csvPath);

  return {
    dryRun,
    skipFetch,
    prevPlayersCount: prevCsv.playerCount,
    nextPlayersCount: nextCsv.playerCount,
    prevTeamsCount,
    nextTeamsCount: teamsResult.totalTeamsInList,
    teamsGenerated: teamsResult.teamsGenerated,
    orphansRemoved: teamsResult.orphansRemoved || [],
    teamsSimulated: Boolean(teamsResult.simulatedWithoutDiskCsv),
    emptyTeamCount,
    emptyTeamSamples,
    espnBackfillResult,
    southAmericaResult,
    brasileiraoResult,
    fetchResult,
    sqliteResult,
    topPlayers: nextCsv.topPlayers,
  };
}

function printHelp() {
  console.log(`Uso: node build_tools/update_all.js [opções]

Opções de coleta / CSV:
  --source=ea|csv        Fonte dos dados (padrão: ea)
  --input=<path|url>     CSV local ou URL HTTP (usado com --source=csv)
  --endpoint=<url>       Endpoint da EA Ratings API (padrão: ${DEFAULT_EA_ENDPOINT})
  --locale=<loc>         Idioma da API EA (padrão: en)
  --limit=<n>            Itens por página na API EA (padrão: 100)
  --delay=<ms>           Intervalo entre páginas em ms (padrão: 250)
  --retries=<n>          Tentativas em caso de HTTP 429/5xx (padrão: 3)
  --max-pages=<n>        Limite de páginas para testes
  --out=<path>           CSV de saída (padrão: ./all_players.csv)
  --min-players=<n>      Mínimo de jogadores para sobrescrever CSV (padrão: 1000)
  --no-backup            Não cria .bak do CSV anterior

Opções de pipeline:
  --skip-fetch           Pula a coleta e regenera times + SQLite usando o CSV atual
  --backfill-espn        Preenche clubes vazios via API da ESPN (mesmo com --skip-fetch)
  --no-espn-backfill     Desativa o preenchimento automático de clubes vazios via ESPN
  --organize-sa          Organiza ligas sul-americanas por país e limpa duplicatas (--skip-fetch)
  --no-organize-sa       Desativa a organização automática das ligas sul-americanas
  --sync-brasileirao     Sincroniza Brasileirão Série A via ESPN (--skip-fetch)
  --no-brasileirao       Desativa a sincronização automática do Brasileirão Série A
  --keep-orphans         Mantém arquivos JSON antigos em data/teams/ fora do novo CSV
  --skip-sqlite          Pula a migração para database/players.db
  --strict-sqlite        Falha se better-sqlite3 não estiver instalado
  --dry-run              Simula a execução sem gravar ou remover arquivos
  --help                 Exibe esta ajuda`);
}

function printReport(summary) {
  const tag = summary.dryRun ? " [DRY-RUN]" : "";
  console.log(`\n📊 Relatório de Atualização${tag}`);
  console.log(`• Jogadores no CSV: ${summary.prevPlayersCount} → ${summary.nextPlayersCount}`);
  if (summary.teamsSimulated) {
    console.log("• Times: simulação pulada porque o novo CSV não foi gravado em disco no dry-run.");
  } else {
    console.log(
      `• Clubes no teamsList.json: ${summary.prevTeamsCount} → ${summary.nextTeamsCount} (${summary.teamsGenerated} gerados)`,
    );
    console.log(`• Arquivos órfãos removidos: ${summary.orphansRemoved.length}`);
  }
  if (summary.espnBackfillResult) {
    console.log(
      `• Backfill ESPN: +${summary.espnBackfillResult.filledCount} jogadores recuperados (${summary.espnBackfillResult.teamsRecovered} clubes em ${summary.espnBackfillResult.leaguesProcessed} ligas)`,
    );
  }
  if (summary.southAmericaResult) {
    console.log(
      `• Ligas Sul-Americanas: ${summary.southAmericaResult.clubsReclassified} clubes organizados por país (${summary.southAmericaResult.playersUpdated} jogadores), Riestra mesclado: ${summary.southAmericaResult.riestraMerged}, Racing UY desambiguado: ${summary.southAmericaResult.racingDisambiguated}`,
    );
  }
  if (summary.brasileiraoResult) {
    const byL = summary.brasileiraoResult.byLeague
      ? Object.entries(summary.brasileiraoResult.byLeague)
          .map(([k, v]) => `${k}: ${v.teamsFetched}`)
          .join(", ")
      : "";
    const detail = byL ? ` — ${byL}` : "";
    console.log(
      `• Ligas API-Native Brasil (ESPN): ${summary.brasileiraoResult.teamsFetched} clubes, ${summary.brasileiraoResult.playersGenerated} jogadores${detail} (sem cruzamento EA FC)`,
    );
  }
  if (summary.emptyTeamCount > 0) {
    console.warn(
      `• ⚠️ Jogadores sem clube na coleta: ${summary.emptyTeamCount} (amostra: ${JSON.stringify(summary.emptyTeamSamples)})`,
    );
  }

  if (summary.sqliteResult.status === "ok") {
    console.log(
      `• SQLite: ✅ ${summary.sqliteResult.inserted} jogadores gravados em ${summary.sqliteResult.dbPath}`,
    );
  } else if (summary.sqliteResult.status === "warning") {
    console.warn(`• SQLite: ⚠️ ${summary.sqliteResult.reason}`);
    console.warn("  Execute 'npm install' e depois 'npm run migrate' para atualizar o players.db.");
  } else {
    console.log(`• SQLite: ⏭️ pulado (${summary.sqliteResult.reason})`);
  }

  if (summary.topPlayers.length > 0) {
    console.log("• Amostra Top 5 do CSV:");
    summary.topPlayers.forEach((p, idx) => {
      console.log(`  ${idx + 1}. ${p.name} (OVR ${p.ovr}) — ${p.team} [${p.league}]`);
    });
  }
}

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  console.log("🚀 Iniciando pipeline automatizada de atualização...");
  runFullUpdate({
    source: opts.source || "ea",
    input: opts.input || opts.positional[0] || "",
    endpoint: opts.endpoint || DEFAULT_EA_ENDPOINT,
    locale: opts.locale || "en",
    limit: opts.limit !== undefined ? parseInt(opts.limit, 10) : 100,
    delayMs: opts.delay !== undefined ? parseInt(opts.delay, 10) : 250,
    retries: opts.retries !== undefined ? parseInt(opts.retries, 10) : 3,
    maxPages: opts["max-pages"] !== undefined ? parseInt(opts["max-pages"], 10) : Infinity,
    csvPath: opts.out ? path.resolve(opts.out) : path.join(__dirname, "../all_players.csv"),
    outDir: opts.outDir ? path.resolve(opts.outDir) : path.join(__dirname, "../data/teams"),
    listPath: opts.list ? path.resolve(opts.list) : path.join(__dirname, "../data/teamsList.json"),
    dbPath: opts.db ? path.resolve(opts.db) : path.join(__dirname, "../database/players.db"),
    minPlayers: opts["min-players"] !== undefined ? parseInt(opts["min-players"], 10) : 1000,
    backup: !Boolean(opts["no-backup"]),
    dryRun: Boolean(opts["dry-run"]),
    skipFetch: Boolean(opts["skip-fetch"]),
    keepOrphans: Boolean(opts["keep-orphans"]),
    skipSqlite: Boolean(opts["skip-sqlite"]),
    strictSqlite: Boolean(opts["strict-sqlite"]),
    backfillEspn: opts["no-espn-backfill"]
      ? false
      : opts["backfill-espn"] !== undefined
        ? Boolean(opts["backfill-espn"])
        : undefined,
    organizeSouthAmerica: opts["no-organize-sa"]
      ? false
      : opts["organize-sa"] !== undefined
        ? Boolean(opts["organize-sa"])
        : undefined,
    syncBrasileirao: opts["no-brasileirao"]
      ? false
      : opts["sync-brasileirao"] !== undefined
        ? Boolean(opts["sync-brasileirao"])
        : undefined,
    onProgress: ({ page, fetched, totalItems }) => {
      const totalLabel = totalItems ? `/${totalItems}` : "";
      console.log(`  Página ${page}: ${fetched}${totalLabel} jogadores coletados...`);
    },
  })
    .then((summary) => {
      printReport(summary);
    })
    .catch((err) => {
      console.error("❌ Erro na atualização:", err.message);
      process.exit(1);
    });
}

module.exports = {
  runFullUpdate,
  readCsvMetrics,
};
