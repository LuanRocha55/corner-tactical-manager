/**
 * badgeService.js
 * Serviço centralizado para busca e cache de escudos de clubes e logos de ligas.
 * Prioriza URLs instantâneas curadas, depois cache local, bulk-fetch por liga no TheSportsDB,
 * API-Football (se chave configurada) e fallback individual limitado por concorrência.
 */

import { Storage } from "./appStorage.js";
import { API_KEYS_CONFIG } from "./apiConfig.js";
import { normalizeStr } from "./appUtils.js";
import {
  getLeagueInfo,
  getInstantLeagueBadgeUrl,
  getLeagueBadgeFallbackUrls,
} from "./leagueCatalog.js";
import {
  getInstantTeamBadgeUrl,
  getTeamBadgeFallbackUrls,
  expandTeamAlias,
} from "./teamBadgeMap.js";

export {
  getInstantTeamBadgeUrl,
  getTeamBadgeFallbackUrls,
  getInstantLeagueBadgeUrl,
  getLeagueBadgeFallbackUrls,
};

// A chave pública antiga ("3") foi desativada pelo TheSportsDB (HTTP 403).
const THESPORTSDB_BASE = "https://www.thesportsdb.com/api/v1/json/123";

function getApiFootballKey() {
  try {
    return (
      (typeof localStorage !== "undefined" && localStorage.getItem("FUT_API_KEY")) ||
      API_KEYS_CONFIG.API_FOOTBALL ||
      ""
    );
  } catch {
    return API_KEYS_CONFIG.API_FOOTBALL || "";
  }
}

// Caches em memória e deduplicação de requisições em andamento
const _memoryCache = {};
const _inFlight = new Map();
const _negativeCache = new Set();
const _leagueTeamsLoaded = new Set();
const _leagueTeamsInFlight = new Map();
let _allLeaguesPromise = null;

// Fila simples para evitar bursts de HTTP 429 no TheSportsDB individual
const MAX_CONCURRENT_LOOKUPS = 3;
let _activeLookups = 0;
const _lookupQueue = [];

function runQueued(task) {
  return new Promise((resolve) => {
    const exec = async () => {
      _activeLookups++;
      try {
        resolve(await task());
      } catch {
        resolve(null);
      } finally {
        _activeLookups--;
        const next = _lookupQueue.shift();
        if (next) next();
      }
    };
    if (_activeLookups < MAX_CONCURRENT_LOOKUPS) {
      exec();
    } else {
      _lookupQueue.push(exec);
    }
  });
}

function buildTeamKeyVariants(name) {
  const raw = String(name || "").trim();
  const noFem = raw.replace(/\s*\(Fem\)\s*$/i, "").trim();
  const expanded = expandTeamAlias(noFem);
  return [...new Set([raw, noFem, expanded].map((x) => normalizeStr(x)).filter(Boolean))];
}

/**
 * Busca todos os escudos de uma liga no TheSportsDB em 1 única requisição e preenche o cache local.
 */
async function ensureLeagueTeamsCached(leagueName) {
  const info = getLeagueInfo(leagueName);
  const sportsDbName = info?.sportsDbName;
  if (!sportsDbName) return;
  if (_leagueTeamsLoaded.has(sportsDbName)) return;
  if (_leagueTeamsInFlight.has(sportsDbName)) {
    return _leagueTeamsInFlight.get(sportsDbName);
  }

  const promise = (async () => {
    try {
      const r = await fetch(
        `${THESPORTSDB_BASE}/search_all_teams.php?l=${encodeURIComponent(sportsDbName)}`,
      );
      if (!r.ok) return;
      const data = await r.json();
      const teams = data?.teams || [];
      for (const t of teams) {
        const badge = t?.strBadge || t?.strTeamBadge;
        if (!badge) continue;
        const candidates = [t.strTeam, t.strTeamShort, t.strAlternate]
          .filter(Boolean)
          .flatMap((s) => String(s).split(/[,/]/))
          .map((s) => s.trim())
          .filter(Boolean);
        for (const c of candidates) {
          const k = normalizeStr(c);
          if (k && !_memoryCache[`tsdb_${k}`]) {
            _memoryCache[`tsdb_${k}`] = badge;
          }
        }
      }
      _leagueTeamsLoaded.add(sportsDbName);
    } catch {
      // Fallback silencioso para buscas individuais
    } finally {
      _leagueTeamsInFlight.delete(sportsDbName);
    }
  })();

  _leagueTeamsInFlight.set(sportsDbName, promise);
  return promise;
}

/**
 * Busca o escudo de um time baseado no nome e na liga.
 */
export async function getTeamBadge(teamName, leagueName = "", { skipInstant = false } = {}) {
  if (!teamName) return null;

  if (!skipInstant) {
    const instant = getInstantTeamBadgeUrl(teamName);
    if (instant) return instant;
  }

  const memKey = `team_${normalizeStr(teamName)}_${skipInstant ? "fb" : "std"}`;
  if (_memoryCache[memKey]) return _memoryCache[memKey];
  if (_negativeCache.has(memKey)) return null;
  if (_inFlight.has(memKey)) return _inFlight.get(memKey);

  const promise = (async () => {
    try {
      const cachedBadge = await Storage.getBadgeFromCache(teamName);
      if (cachedBadge) {
        _memoryCache[memKey] = cachedBadge;
        return cachedBadge;
      }

      let badgeUrl = null;

      // 1. Bulk-fetch por liga no TheSportsDB (1 requisição por liga inteira)
      if (leagueName) {
        await ensureLeagueTeamsCached(leagueName);
        for (const variant of buildTeamKeyVariants(teamName)) {
          if (_memoryCache[`tsdb_${variant}`]) {
            badgeUrl = _memoryCache[`tsdb_${variant}`];
            break;
          }
        }
      }

      // 2. API-Football (se chave configurada pelo usuário)
      const apiKey = getApiFootballKey();
      if (!badgeUrl && apiKey) {
        badgeUrl = await runQueued(() => fetchFromAPIFootball(teamName, apiKey));
      }

      // 3. Fallback individual no TheSportsDB (fila limitada a 3 simultâneas)
      if (!badgeUrl) {
        badgeUrl = await runQueued(() => fetchFromTheSportsDB(teamName));
      }

      if (badgeUrl) {
        _memoryCache[memKey] = badgeUrl;
        await Storage.saveBadgeToCache(teamName, badgeUrl);
      } else {
        _negativeCache.add(memKey);
      }

      return badgeUrl || null;
    } catch (error) {
      console.error(`Erro ao buscar badge para ${teamName}:`, error);
      return null;
    } finally {
      _inFlight.delete(memKey);
    }
  })();

  _inFlight.set(memKey, promise);
  return promise;
}

/**
 * Busca logo da competição (API-Sports instantâneo, cache local, TheSportsDB lookup).
 */
export async function getCompetitionBadge(leagueName, { skipInstant = false } = {}) {
  if (!leagueName) return null;

  if (!skipInstant) {
    const instant = getInstantLeagueBadgeUrl(leagueName);
    if (instant) return instant;
  }

  const cacheKey = `league_${leagueName}`;
  const memKey = `${cacheKey}_${skipInstant ? "fb" : "std"}`;

  if (_memoryCache[memKey]) return _memoryCache[memKey];
  if (_negativeCache.has(memKey)) return null;
  if (_inFlight.has(memKey)) return _inFlight.get(memKey);

  const promise = (async () => {
    try {
      const cached = await Storage.getBadgeFromCache(cacheKey);
      if (cached) {
        _memoryCache[memKey] = cached;
        return cached;
      }

      const info = getLeagueInfo(leagueName);
      let url = null;

      if (info.sportsDbId) {
        url = await runQueued(() => fetchLeagueByIdFromTheSportsDB(info.sportsDbId));
      }
      if (!url) {
        url = await runQueued(() =>
          fetchLeagueFromTheSportsDB(info.sportsDbName || leagueName),
        );
      }

      if (url) {
        _memoryCache[memKey] = url;
        await Storage.saveBadgeToCache(cacheKey, url);
      } else {
        _negativeCache.add(memKey);
      }

      return url || null;
    } finally {
      _inFlight.delete(memKey);
    }
  })();

  _inFlight.set(memKey, promise);
  return promise;
}

// --- PROVEDORES ---

async function fetchFromAPIFootball(teamName, apiKey) {
  if (!apiKey) return null;
  const searchName = expandTeamAlias(teamName);
  if (searchName.length < 3) return null;
  try {
    const response = await fetch(
      `https://v3.football.api-sports.io/teams?search=${encodeURIComponent(searchName)}`,
      {
        headers: {
          "x-apisports-key": apiKey,
        },
      },
    );
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.errors && Object.keys(data.errors).length > 0) return null;
    return data?.response?.[0]?.team?.logo || null;
  } catch (error) {
    console.error("Erro na API-Football:", error);
    return null;
  }
}

async function fetchFromTheSportsDB(teamName) {
  try {
    const expanded = expandTeamAlias(teamName);
    const cleanName = teamName.replace(/\s*\(Fem\)$/i, "").trim();
    const queries = [...new Set([expanded, cleanName, teamName].filter((q) => q.length >= 2))];

    for (const q of queries) {
      const r = await fetch(
        `${THESPORTSDB_BASE}/searchteams.php?t=${encodeURIComponent(q)}`,
      );
      if (!r.ok) continue;
      const data = await r.json();
      const firstTeam = data?.teams?.find((t) => t.strSport === "Soccer") || data?.teams?.[0];
      const badge = firstTeam?.strBadge || firstTeam?.strTeamBadge;
      if (badge) return badge;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchLeagueByIdFromTheSportsDB(sportsDbId) {
  try {
    const r = await fetch(
      `${THESPORTSDB_BASE}/lookupleague.php?id=${encodeURIComponent(sportsDbId)}`,
    );
    if (!r.ok) return null;
    const data = await r.json();
    const league = data?.leagues?.[0];
    return league?.strBadge || league?.strLogo || null;
  } catch {
    return null;
  }
}

async function getAllTheSportsDBLeagues() {
  if (_allLeaguesPromise) return _allLeaguesPromise;
  _allLeaguesPromise = fetch(
    `${THESPORTSDB_BASE}/all_leagues.php`,
  )
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => (data?.leagues || []).filter((l) => l.strSport === "Soccer"))
    .catch(() => {
      _allLeaguesPromise = null;
      return [];
    });
  return _allLeaguesPromise;
}

async function fetchLeagueFromTheSportsDB(leagueName) {
  try {
    const leagues = await getAllTheSportsDBLeagues();
    const lower = String(leagueName || "").toLowerCase();
    const league = leagues.find(
      (l) =>
        (l.strLeague || "").toLowerCase() === lower ||
        (l.strLeagueAlternate &&
          l.strLeagueAlternate.toLowerCase().includes(lower)),
    );
    if (!league) return null;
    if (league.strBadge) return league.strBadge;
    if (league.idLeague) return await fetchLeagueByIdFromTheSportsDB(league.idLeague);
    return null;
  } catch {
    return null;
  }
}
