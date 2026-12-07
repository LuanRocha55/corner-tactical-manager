const fs = require("fs");
const path = require("path");
const { normalizeString } = require("./gerador.js");
const { CANONICAL_HEADERS } = require("./fetch_ea_ratings.js");

const ESPN_SITE_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";

const ESPN_LEAGUE_SLUGS = {
  // Ligas afetadas por team: null no EA FC 26
  eredivisie: "ned.1",
  "serie bkt": "ita.2",
  "laliga hypermotion": "esp.2",
  "trendyol super lig": "tur.1",
  superliga: "rou.1",
  allsvenskan: "swe.1",
  eliteserien: "nor.1",
  lpf: "arg.1",
  "primera division": "arg.1",
  "roshn saudi league": "ksa.1",
  "3f superliga": "den.1",
  "efl league two": "eng.4",
  "ligue 2 bkt": "fra.2",
  "liga portugal": "por.1",
  "arkema pl": "fra.w.1",
  "brack super league": "sui.1",
  cssl: "sui.1",
  "liga f moeve": "esp.w.1",
  "liga f": "esp.w.1",
  "1a pro league": "bel.1",
  "barclays wsl": "eng.w.1",
  // Principais ligas adicionais (prevenção)
  "premier league": "eng.1",
  "efl championship": "eng.2",
  "efl league one": "eng.3",
  "laliga ea sports": "esp.1",
  bundesliga: "ger.1",
  "bundesliga 2": "ger.2",
  "serie a enilive": "ita.1",
  "ligue 1 mcdonald's": "fra.1",
  mls: "usa.1",
  nwsl: "usa.nwsl",
  "liga bbva mx": "mex.1",
  "scottish prem": "sco.1",
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalizePlayerName(str) {
  return normalizeString(str)
    .replace(/['’`´.-]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveEspnSlugForLeague(leagueName) {
  const norm = normalizeString(leagueName);
  if (!norm) return null;
  if (ESPN_LEAGUE_SLUGS[norm]) return ESPN_LEAGUE_SLUGS[norm];
  return null;
}

/**
 * Lê os JSONs existentes em `outDir` (data/teams/) para preservar os nomes canônicos
 * já utilizados pelo jogo (ex.: "Ajax", "PSV", "Feyenoord", "AZ").
 */
function loadKnownTeamsByLeague(outDir) {
  const byLeague = new Map();
  if (!outDir || !fs.existsSync(outDir)) return byLeague;

  for (const file of fs.readdirSync(outDir)) {
    if (!file.endsWith(".json")) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(outDir, file), "utf8"));
      const rawHome = String(data?.matchInfo?.home || "").trim();
      const home = rawHome.replace(/\s*\(Fem\)\s*$/i, "").trim();
      const leagueNorm = normalizeString(data?.matchInfo?.tournament || "");
      if (!home || !leagueNorm) continue;
      if (!byLeague.has(leagueNorm)) byLeague.set(leagueNorm, new Set());
      byLeague.get(leagueNorm).add(home);
    } catch {
      // ignora JSON inválido
    }
  }

  return byLeague;
}

function addKnownTeam(byLeague, leagueNorm, teamName) {
  const clean = String(teamName || "").trim();
  if (!clean || !leagueNorm) return;
  if (!byLeague.has(leagueNorm)) byLeague.set(leagueNorm, new Set());
  byLeague.get(leagueNorm).add(clean);
}

const CLUB_AFFIXES = new Set([
  "fc",
  "cf",
  "cd",
  "ss",
  "ssc",
  "rc",
  "rcd",
  "ud",
  "sd",
  "ca",
  "sc",
  "ac",
  "as",
  "fk",
  "if",
  "bk",
  "afc",
  "sv",
  "vfl",
  "vfb",
  "fsv",
  "tsv",
  "spvgg",
  "club",
]);

function normalizeClubCore(str) {
  const tokens = normalizePlayerName(str)
    .split(" ")
    .filter(Boolean)
    .map((t) => {
      if (t === "utd") return "united";
      if (t === "jrs") return "juniors";
      if (t === "r") return "real";
      return t;
    });
  const stripped = tokens.filter((t) => !CLUB_AFFIXES.has(t));
  return (stripped.length > 0 ? stripped : tokens).join(" ");
}

/**
 * Resolve o nome canônico de um clube da ESPN contra `knownNames` (nomes existentes no jogo).
 */
function resolveCanonicalTeamName(espnTeam, knownNames) {
  const display = String(
    espnTeam?.displayName || espnTeam?.name || espnTeam?.shortDisplayName || "",
  ).trim();
  const shortDisp = String(espnTeam?.shortDisplayName || espnTeam?.name || "").trim();
  const candidatesRaw = [display, shortDisp].filter(Boolean);
  if (candidatesRaw.length === 0) return "";

  if (!knownNames || knownNames.size === 0) {
    return display || shortDisp;
  }

  const knownArr = Array.from(knownNames).map((name) => ({
    raw: name,
    norm: normalizePlayerName(name),
    core: normalizeClubCore(name),
  }));

  // 1. Match exato normalizado (testando displayName e shortDisplayName)
  for (const cand of candidatesRaw) {
    const cNorm = normalizePlayerName(cand);
    const exact = knownArr.find((k) => k.norm === cNorm);
    if (exact) return exact.raw;
  }

  // 2. Match exato após remover prefixos/sufixos de clube (CD, SS, RC, FC) e expandir abreviações
  for (const cand of candidatesRaw) {
    const cCore = normalizeClubCore(cand);
    if (!cCore || cCore.length < 3) continue;
    const coreMatches = knownArr.filter((k) => k.core === cCore);
    if (coreMatches.length === 1) return coreMatches[0].raw;
  }

  // 3. Match único por prefixo/sufixo de palavra (ex.: "Ajax Amsterdam" -> "Ajax", "SS Juve Stabia" -> "Juve Stabia")
  const dispNorm = normalizePlayerName(display);
  const dispCore = normalizeClubCore(display);
  const matches = knownArr.filter((k) => {
    if (!k.norm || k.norm.length < 2) return false;
    if (
      dispNorm.startsWith(`${k.norm} `) ||
      dispNorm.endsWith(` ${k.norm}`) ||
      k.norm.startsWith(`${dispNorm} `) ||
      k.norm.endsWith(` ${dispNorm}`)
    ) {
      return true;
    }
    if (
      k.core &&
      dispCore &&
      k.core.length >= 4 &&
      dispCore.length >= 4 &&
      (dispCore.startsWith(`${k.core} `) ||
        dispCore.endsWith(` ${k.core}`) ||
        k.core.startsWith(`${dispCore} `) ||
        k.core.endsWith(` ${dispCore}`))
    ) {
      return true;
    }
    return false;
  });

  if (matches.length === 1) {
    return matches[0].raw;
  }

  return display || shortDisp;
}

function addToIndex(map, key, teamName) {
  if (!key || !teamName) return;
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(teamName);
}

/**
 * Indexa elencos de uma liga em 3 níveis (exato, tokens ordenados, inicial + sobrenome).
 */
function buildLeagueRosterIndex(teamRosters) {
  const exact = new Map();
  const sortedTokens = new Map();
  const initialSurname = new Map();

  for (const { teamName, athletes } of teamRosters || []) {
    if (!teamName || !Array.isArray(athletes)) continue;
    for (const athlete of athletes) {
      if (!athlete || typeof athlete !== "object") continue;
      const variants = [
        athlete.fullName,
        athlete.displayName,
        athlete.shortName,
        athlete.name,
      ].filter(Boolean);

      for (const variant of variants) {
        const norm = normalizePlayerName(variant);
        if (!norm) continue;
        addToIndex(exact, norm, teamName);

        const tokens = norm.split(" ").filter(Boolean);
        if (tokens.length >= 2) {
          const sortedKey = [...tokens].sort().join(" ");
          addToIndex(sortedTokens, sortedKey, teamName);

          const firstInitial = tokens[0][0];
          const lastToken = tokens[tokens.length - 1];
          if (firstInitial && lastToken.length >= 4) {
            addToIndex(initialSurname, `${firstInitial}|${lastToken}`, teamName);
          }
        }
      }
    }
  }

  return { exact, sortedTokens, initialSurname };
}

/**
 * Casa um jogador no índice da liga apenas quando o resultado é unívoco (Set.size === 1).
 */
function matchPlayerInLeagueRoster(playerName, rosterIndex) {
  if (!playerName || !rosterIndex) return "";
  const norm = normalizePlayerName(playerName);
  if (!norm) return "";

  const exactSet = rosterIndex.exact.get(norm);
  if (exactSet && exactSet.size === 1) {
    return Array.from(exactSet)[0];
  }

  const tokens = norm.split(" ").filter(Boolean);
  if (tokens.length >= 2) {
    const sortedKey = [...tokens].sort().join(" ");
    const sortedSet = rosterIndex.sortedTokens.get(sortedKey);
    if (sortedSet && sortedSet.size === 1) {
      return Array.from(sortedSet)[0];
    }

    const firstInitial = tokens[0][0];
    const lastToken = tokens[tokens.length - 1];
    if (firstInitial && lastToken.length >= 4) {
      const initSet = rosterIndex.initialSurname.get(`${firstInitial}|${lastToken}`);
      if (initSet && initSet.size === 1) {
        return Array.from(initSet)[0];
      }
    }
  }

  return "";
}

async function fetchJsonBestEffort(url, { fetchImpl, retries = 1 }) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "CornerTacticalManager/1.0",
        },
      });
      if (res.ok) return await res.json();
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await sleep(300 * (attempt + 1));
        continue;
      }
      return null;
    } catch {
      if (attempt < retries) {
        await sleep(300 * (attempt + 1));
        continue;
      }
      return null;
    }
  }
  return null;
}

function flattenEspnAthletes(rosterPayload) {
  const raw = rosterPayload?.athletes;
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    if (Array.isArray(entry.items)) {
      out.push(...entry.items);
    } else {
      out.push(entry);
    }
  }
  return out;
}

async function runWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length || 1));
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Preenche in-place a coluna Team de linhas vazias usando a API pública da ESPN.
 * Nunca sobrescreve linhas que já possuem Team preenchido.
 */
async function backfillMissingTeamsFromEspn({
  rows,
  headers = CANONICAL_HEADERS,
  knownTeamsByLeague = new Map(),
  concurrency = 5,
  retries = 1,
  fetchImpl = globalThis.fetch,
  onProgress = null,
} = {}) {
  const idxName = headers.indexOf("Name");
  const idxLeague = headers.indexOf("League");
  const idxTeam = headers.indexOf("Team");

  if (!Array.isArray(rows) || idxName === -1 || idxLeague === -1 || idxTeam === -1) {
    return {
      filledCount: 0,
      remainingEmptyCount: 0,
      leaguesProcessed: 0,
      teamsRecovered: 0,
      perLeagueStats: [],
    };
  }

  if (typeof fetchImpl !== "function") {
    throw new Error("fetch indisponível neste ambiente para backfill ESPN.");
  }

  // Clona knownTeamsByLeague e complementa com clubes já preenchidos no próprio dataset
  const knownMap = new Map();
  for (const [k, set] of (knownTeamsByLeague instanceof Map ? knownTeamsByLeague : new Map()).entries()) {
    knownMap.set(k, new Set(set));
  }

  const missingBySlug = new Map();
  for (const row of rows) {
    const leagueRaw = String(row[idxLeague] || "").trim();
    const leagueNorm = normalizeString(leagueRaw);
    const team = String(row[idxTeam] || "").trim();
    if (team) {
      addKnownTeam(knownMap, leagueNorm, team);
      continue;
    }
    const slug = resolveEspnSlugForLeague(leagueRaw);
    if (!slug) continue;
    if (!missingBySlug.has(slug)) {
      missingBySlug.set(slug, { slug, leagueRaw, leagueNorm, rows: [] });
    }
    missingBySlug.get(slug).rows.push(row);
  }

  let filledCount = 0;
  const recoveredTeamsGlobal = new Set();
  const perLeagueStats = [];

  for (const group of missingBySlug.values()) {
    const { slug, leagueRaw, leagueNorm, rows: targetRows } = group;
    const teamsUrl = `${ESPN_SITE_BASE}/${encodeURIComponent(slug)}/teams?limit=100`;
    const teamsPayload = await fetchJsonBestEffort(teamsUrl, { fetchImpl, retries });
    const rawTeams = teamsPayload?.sports?.[0]?.leagues?.[0]?.teams || [];

    if (!Array.isArray(rawTeams) || rawTeams.length === 0) {
      perLeagueStats.push({
        league: leagueRaw,
        slug,
        missing: targetRows.length,
        filled: 0,
        teamsFetched: 0,
      });
      continue;
    }

    const knownNames = knownMap.get(leagueNorm) || new Set();
    const espnTeams = rawTeams
      .map((entry) => entry?.team || entry)
      .filter((t) => t && t.id);

    const teamRosters = await runWithConcurrency(espnTeams, concurrency, async (t) => {
      const rosterUrl = `${ESPN_SITE_BASE}/${encodeURIComponent(slug)}/teams/${encodeURIComponent(t.id)}/roster`;
      const rosterPayload = await fetchJsonBestEffort(rosterUrl, { fetchImpl, retries });
      if (!rosterPayload) return null;
      const canonicalName = resolveCanonicalTeamName(t, knownNames);
      const athletes = flattenEspnAthletes(rosterPayload);
      return { teamName: canonicalName, athletes };
    });

    const validRosters = teamRosters.filter(Boolean);
    const rosterIndex = buildLeagueRosterIndex(validRosters);

    let leagueFilled = 0;
    for (const row of targetRows) {
      if (String(row[idxTeam] || "").trim()) continue;
      const matched = matchPlayerInLeagueRoster(row[idxName], rosterIndex);
      if (matched) {
        row[idxTeam] = matched;
        filledCount++;
        leagueFilled++;
        recoveredTeamsGlobal.add(`${leagueNorm}:${matched}`);
      }
    }

    perLeagueStats.push({
      league: leagueRaw,
      slug,
      missing: targetRows.length,
      filled: leagueFilled,
      teamsFetched: validRosters.length,
    });

    if (typeof onProgress === "function") {
      onProgress({
        league: leagueRaw,
        slug,
        missing: targetRows.length,
        filled: leagueFilled,
        teamsFetched: validRosters.length,
      });
    }
  }

  let remainingEmptyCount = 0;
  for (const row of rows) {
    if (!String(row[idxTeam] || "").trim()) remainingEmptyCount++;
  }

  return {
    filledCount,
    remainingEmptyCount,
    leaguesProcessed: missingBySlug.size,
    teamsRecovered: recoveredTeamsGlobal.size,
    perLeagueStats,
  };
}

module.exports = {
  ESPN_SITE_BASE,
  ESPN_LEAGUE_SLUGS,
  normalizePlayerName,
  resolveEspnSlugForLeague,
  loadKnownTeamsByLeague,
  resolveCanonicalTeamName,
  buildLeagueRosterIndex,
  matchPlayerInLeagueRoster,
  backfillMissingTeamsFromEspn,
};
