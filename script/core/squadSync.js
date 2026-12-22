/**
 * squadSync.js
 * Serviço para sincronizar o elenco local com API-Football ou TheSportsDB (gratuito),
 * enriquecer atributos via SQLite/CSV e importar elencos locais (JSON/CSV).
 */

import { API_KEYS_CONFIG } from "./apiConfig.js";
import { expandAptitudes } from "./appCore.js";
import { normalizePlayer } from "./appUtils.js";
import { organizeSquadGroups } from "./squadGroups.js";
import { isFemaleLeague, isApiNativeLeague } from "./leagueCatalog.js";
import { Storage } from "./appStorage.js";
import { logInfo, logWarn } from "./appLogger.js";

const API_FOOTBALL_BASE = "https://v3.football.api-sports.io";
const THESPORTSDB_BASE = "https://www.thesportsdb.com/api/v1/json/123";
const ESPN_SITE_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const ESPN_SEARCH_BASE = "https://site.web.api.espn.com/apis/common/v3/search";

const CLUB_NOISE_TOKENS = new Set([
  "fc", "cf", "sc", "ac", "cr", "ec", "ca", "club", "clube",
  "ssc", "sl", "ogc", "rcd", "calcio", "1",
  "ud", "cd", "rc", "sv", "vfb", "bsc", "fk", "sk", "ss", "as", "afc",
  "1899", "1904", "04", "05",
]);

let _csvCachePromise = null;
const _espnLeagueTeamsCache = new Map();

/**
 * Obtém dinamicamente a chave da API-Football configurada no navegador ou apiKeys.js.
 */
export function getApiFootballKey() {
  try {
    const stored =
      typeof localStorage !== "undefined"
        ? localStorage.getItem("FUT_API_KEY")
        : "";
    return (stored || API_KEYS_CONFIG.API_FOOTBALL || "").trim();
  } catch {
    return (API_KEYS_CONFIG.API_FOOTBALL || "").trim();
  }
}

/**
 * Retorna o provedor ativo para sincronização de elencos.
 */
export function getActiveSyncSource() {
  return getApiFootballKey() ? "api-football" : "thesportsdb";
}

function normText(str) {
  return String(str || "")
    .replace(/[øØ]/g, "o")
    .replace(/[łŁ]/g, "l")
    .replace(/[đĐ]/g, "d")
    .replace(/[ðÐ]/g, "d")
    .replace(/ß/g, "ss")
    .replace(/[æÆ]/g, "ae")
    .replace(/[œŒ]/g, "oe")
    .replace(/[þÞ]/g, "th")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeClubLookupKey(name, stripTokens = false) {
  const n = normText(name);
  if (!stripTokens || !n) return n;
  const parts = n.split(" ").filter((tok) => tok && !CLUB_NOISE_TOKENS.has(tok));
  return parts.join(" ") || n;
}

function dbgToast(msg, color) {
  if (typeof window !== "undefined" && typeof CustomEvent !== "undefined") {
    window.dispatchEvent(new CustomEvent("dbgToast", { detail: { msg, color } }));
  }
}

const POSITION_MAP = {
  GK: "GOL",
  GL: "GOL",
  GOL: "GOL",
  SW: "ZE",
  CB: "ZE",
  RCB: "ZD",
  LCB: "ZE",
  ZE: "ZE",
  ZD: "ZD",
  RB: "LD",
  RWB: "LD",
  LD: "LD",
  LB: "LE",
  LWB: "LE",
  LE: "LE",
  CDM: "VOL",
  RDM: "VOL",
  LDM: "VOL",
  VOL: "VOL",
  CM: "MC",
  RCM: "MC",
  LCM: "MC",
  MC: "MC",
  CAM: "MEI",
  RAM: "MEI",
  LAM: "MEI",
  MEI: "MEI",
  RM: "MD",
  MD: "MD",
  LM: "ME",
  ME: "ME",
  RW: "PD",
  PD: "PD",
  LW: "PE",
  PE: "PE",
  CF: "SA",
  RF: "SA",
  LF: "SA",
  SA: "SA",
  ST: "CA",
  CA: "CA",
};

export function mapFIFAtoDash(fifaPos) {
  const key = String(fifaPos || "").trim().toUpperCase();
  if (!key) return null;
  return POSITION_MAP[key] || null;
}

function parsePosList(rawStr) {
  return String(rawStr || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(mapFIFAtoDash)
    .filter(Boolean);
}

function mapGenericPosition(posText) {
  const t = normText(posText);
  if (!t) return "MC";
  if (t.includes("goalkeeper") || t === "gk" || t === "gol" || t === "g") return "GOL";
  if (t.includes("left back") || t.includes("left wing back")) return "LE";
  if (t.includes("right back") || t.includes("right wing back")) return "LD";
  if (t.includes("defender") || t.includes("back") || t === "d" || t === "cd") return "ZE";
  if (t.includes("defensive mid")) return "VOL";
  if (t.includes("attacking mid")) return "MEI";
  if (t.includes("left wing")) return "PE";
  if (t.includes("right wing")) return "PD";
  if (t.includes("left mid")) return "ME";
  if (t.includes("right mid")) return "MD";
  if (t.includes("midfield") || t === "m") return "MC";
  if (
    t.includes("forward") ||
    t.includes("striker") ||
    t.includes("attacker") ||
    t.includes("winger") ||
    t === "f" ||
    t === "fw"
  ) {
    return "CA";
  }
  return mapFIFAtoDash(posText) || "MC";
}

function clampStat(val, fallback = 65) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return Math.max(10, Math.min(99, Math.round(fallback)));
  return Math.max(10, Math.min(99, Math.round(n)));
}

function parseIntOrNull(val) {
  if (val === null || val === undefined || val === "") return null;
  const n = parseInt(String(val).trim(), 10);
  return Number.isFinite(n) ? n : null;
}

function getRowField(row, ...keys) {
  if (!row || typeof row !== "object") return undefined;
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== "") return row[key];
  }
  if (!row._lowerKeys) {
    const lower = {};
    for (const [k, v] of Object.entries(row)) {
      if (k !== "_lowerKeys") lower[k.toLowerCase().trim()] = v;
    }
    row._lowerKeys = lower;
  }
  for (const key of keys) {
    const v = row._lowerKeys[key.toLowerCase()];
    if (v !== undefined && v !== "") return v;
  }
  return undefined;
}

/**
 * Parser RFC-4180 para uma linha CSV com aspas duplicadas ("").
 */
export function parseCSVLine(text, sep = ",") {
  const ret = [];
  let inQuote = false;
  let value = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuote) {
      if (char === '"') {
        if (i < text.length - 1 && text[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          inQuote = false;
        }
      } else {
        value += char;
      }
    } else if (char === '"') {
      inQuote = true;
    } else if (char === sep) {
      ret.push(value.trim());
      value = "";
    } else {
      value += char;
    }
  }
  ret.push(value.trim());
  return ret;
}

/**
 * Converte texto CSV (CRLF/LF/BOM, separadores , ; ou \t) em array de objetos.
 */
export function parseCSVText(text) {
  const clean = String(text || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
  const lines = clean.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const firstLine = lines[0];
  const sep = firstLine.includes(";")
    ? ";"
    : firstLine.includes("\t")
      ? "\t"
      : ",";

  const headers = parseCSVLine(firstLine, sep).map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i], sep);
    const obj = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = values[idx] !== undefined ? values[idx] : "";
    });
    rows.push(obj);
  }
  return rows;
}

function broadRole(pos) {
  const dash = mapGenericPosition(pos);
  if (dash === "GOL") return "gk";
  if (["ZE", "ZD", "LE", "LD"].includes(dash)) return "def";
  if (["VOL", "MC", "MEI", "ME", "MD"].includes(dash)) return "mid";
  if (["CA", "SA", "PE", "PD"].includes(dash)) return "atk";
  return "";
}

const NATION_ALIASES = {
  holland: "netherlands",
  brasil: "brazil",
  usa: "united states",
  "united states of america": "united states",
  "korea republic": "south korea",
  "republic of ireland": "ireland",
  "ir iran": "iran",
  turkiye: "turkey",
  "cote divoire": "ivory coast",
  "czech republic": "czechia",
};

function normalizeNationForMatch(raw) {
  const n = normText(raw);
  if (!n || n === "int") return "";
  return NATION_ALIASES[n] || n;
}

function isCandidateFemale(c) {
  const gender = normText(getRowField(c, "Gender", "gender", "sex"));
  if (["f", "female", "fem", "women"].includes(gender)) return true;
  if (["m", "male", "masc", "men"].includes(gender)) return false;
  const league = getRowField(c, "League", "league_name", "league") || "";
  return isFemaleLeague(league);
}

/**
 * Busca um jogador em uma lista de registros CSV/SQLite usando normalização
 * de acentos/transliteração, gênero, função (GK vs linha), idade e nacionalidade.
 */
export function matchPlayerRecord(apiName, candidates, teamName = "", preferredPos = "", meta = {}) {
  if (!apiName || !Array.isArray(candidates) || candidates.length === 0) return null;

  const targetNorm = normText(apiName);
  if (!targetNorm) return null;
  const teamNorm = normText(teamName);
  const prefRole = preferredPos ? broadRole(preferredPos) : "";
  const targetNation = normalizeNationForMatch(meta?.nationality || "");
  const targetAge = parseIntOrNull(meta?.age);
  const hasValidTargetAge = targetAge !== null && targetAge >= 15 && targetAge <= 48;
  const targetFemale = typeof meta?.isFemale === "boolean" ? meta.isFemale : null;

  const isSameClub = (c) => {
    if (!teamNorm) return false;
    const cTeam = normText(getRowField(c, "Team", "club_name", "club", "team_name", "team"));
    return Boolean(cTeam && (cTeam === teamNorm || cTeam.includes(teamNorm) || teamNorm.includes(cTeam)));
  };

  const isNationCompatible = (c) => {
    if (!targetNation) return true;
    const cNation = normalizeNationForMatch(
      getRowField(c, "Nation", "nationality_name", "nationality"),
    );
    if (!cNation) return true;
    return cNation === targetNation;
  };

  const passesHardFilters = (c) => {
    if (targetFemale !== null && isCandidateFemale(c) !== targetFemale) {
      return false;
    }

    if (prefRole) {
      const cPos = getRowField(c, "Position", "player_positions", "position");
      const cRole = cPos ? broadRole(cPos) : "";
      if (cRole && (prefRole === "gk") !== (cRole === "gk")) {
        return false;
      }
    }

    if (hasValidTargetAge) {
      const cAge = parseIntOrNull(getRowField(c, "Age", "age"));
      if (cAge !== null && cAge >= 15 && cAge <= 48) {
        const maxDiff = isSameClub(c) ? 3 : 2;
        if (Math.abs(cAge - targetAge) > maxDiff) {
          return false;
        }
      }
    }

    return true;
  };

  const filteredCandidates = candidates.filter(passesHardFilters);
  if (filteredCandidates.length === 0) return null;

  const getCandName = (c) =>
    normText(getRowField(c, "Name", "short_name", "name", "player_name", "known_as"));

  const targetParts = targetNorm.split(" ").filter(Boolean);
  const tFirst = targetParts[0] || "";
  const tLast = targetParts[targetParts.length - 1] || "";

  const pickBest = (matches) => {
    if (matches.length === 0) return null;
    if (matches.length === 1) return matches[0];
    let best = matches[0];
    let bestScore = -1;
    for (const c of matches) {
      let score = parseIntOrNull(getRowField(c, "OVR", "overall", "ovr")) || 0;
      if (isSameClub(c)) score += 1000;
      if (targetNation && isNationCompatible(c)) score += 400;
      if (prefRole) {
        const cPos = getRowField(c, "Position", "player_positions", "position");
        const cRole = cPos ? broadRole(cPos) : "";
        if (cRole === prefRole) score += 200;
      }
      if (hasValidTargetAge) {
        const cAge = parseIntOrNull(getRowField(c, "Age", "age"));
        if (cAge !== null) score -= Math.abs(cAge - targetAge) * 40;
      }
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  };

  // Regra 1 (alta certeza): Match exato de nome completo
  const exactMatches = filteredCandidates.filter((c) => getCandName(c) === targetNorm);
  if (exactMatches.length > 0) {
    const sameClubExact = exactMatches.filter(isSameClub);
    if (sameClubExact.length > 0) return pickBest(sameClubExact);

    // Fora do mesmo clube: só aceita nome composto + mesma nacionalidade + resultado unívoco
    if (targetParts.length >= 2) {
      const outsideExact = exactMatches.filter((c) => isNationCompatible(c));
      if (outsideExact.length === 1) return outsideExact[0];
    }
    return null;
  }

  // Regra 2 (alta certeza): Abreviação explícita no primeiro nome ("B. Fernandes" / "J. Hato") no mesmo clube
  if (targetParts.length >= 2 && teamNorm && tLast.length >= 3) {
    const tFirstInitial = tFirst[0];
    const abbrevMatches = filteredCandidates.filter((c) => {
      if (!isSameClub(c)) return false;
      const cParts = getCandName(c).split(" ").filter(Boolean);
      if (cParts.length < 2) return false;
      const cFirst = cParts[0];
      const cLast = cParts[cParts.length - 1];
      const isAbbrev = tFirst.length <= 2 || cFirst.length <= 2;
      return isAbbrev && cFirst[0] === tFirstInitial && cLast === tLast;
    });
    if (abbrevMatches.length === 1) return abbrevMatches[0];
  }

  return null;
}

function buildCanonicalDetailedStats(csvP, baseOvr) {
  if (!csvP) return generateDefaultDetailedStats(baseOvr);

  const pick = (...keys) => {
    const val = parseIntOrNull(getRowField(csvP, ...keys));
    return clampStat(val ?? baseOvr, baseOvr);
  };

  return {
    acceleration: pick("Acceleration", "acceleration"),
    sprintSpeed: pick("Sprint Speed", "sprint_speed"),
    positioning: pick("Positioning", "positioning"),
    finishing: pick("Finishing", "finishing"),
    shotPower: pick("Shot Power", "shot_power"),
    longShots: pick("Long Shots", "long_shots"),
    volleys: pick("Volleys", "volleys"),
    penalties: pick("Penalties", "penalties"),
    vision: pick("Vision", "vision"),
    crossing: pick("Crossing", "crossing"),
    freeKickAccuracy: pick("Free Kick Accuracy", "free_kick_accuracy", "fk_acc"),
    shortPassing: pick("Short Passing", "short_passing"),
    longPassing: pick("Long Passing", "long_passing"),
    curve: pick("Curve", "curve"),
    dribbling: pick("Dribbling", "dribbling"),
    agility: pick("Agility", "agility"),
    balance: pick("Balance", "balance"),
    reactions: pick("Reactions", "reactions"),
    ballControl: pick("Ball Control", "ball_control"),
    composure: pick("Composure", "composure"),
    interceptions: pick("Interceptions", "interceptions"),
    headingAccuracy: pick("Heading Accuracy", "heading_accuracy", "heading_acc"),
    defAwareness: pick("Def Awareness", "def_awareness", "def_aware"),
    standingTackle: pick("Standing Tackle", "standing_tackle", "stand_tackle"),
    slidingTackle: pick("Sliding Tackle", "sliding_tackle", "slide_tackle"),
    jumping: pick("Jumping", "jumping"),
    stamina: pick("Stamina", "power_stamina", "stamina"),
    strength: pick("Strength", "strength"),
    aggression: pick("Aggression", "aggression"),
  };
}

function generateDefaultDetailedStats(ovr) {
  const v = clampStat(ovr, 70);
  return {
    acceleration: v,
    sprintSpeed: v,
    positioning: v,
    finishing: v,
    shotPower: v,
    longShots: v,
    volleys: v,
    penalties: v,
    vision: v,
    crossing: v,
    freeKickAccuracy: v,
    shortPassing: v,
    longPassing: v,
    curve: v,
    dribbling: v,
    agility: v,
    balance: v,
    reactions: v,
    ballControl: v,
    composure: v,
    interceptions: v,
    headingAccuracy: v,
    defAwareness: v,
    standingTackle: v,
    slidingTackle: v,
    jumping: v,
    stamina: Math.max(60, v),
    strength: v,
    aggression: v,
  };
}

function buildPlayerStats(csvP, aptitudes, baseOvr) {
  const isGK = aptitudes.includes("GOL");
  if (isGK) {
    const alc = clampStat(
      parseIntOrNull(getRowField(csvP, "GK Diving", "goalkeeping_diving", "gk_diving")),
      baseOvr,
    );
    const seg = clampStat(
      parseIntOrNull(getRowField(csvP, "GK Handling", "goalkeeping_handling", "gk_handling")),
      baseOvr,
    );
    const ref = clampStat(
      parseIntOrNull(getRowField(csvP, "GK Reflexes", "goalkeeping_reflexes", "gk_reflexes")),
      baseOvr,
    );
    const pos = clampStat(
      parseIntOrNull(getRowField(csvP, "GK Positioning", "goalkeeping_positioning", "gk_positioning")),
      baseOvr,
    );
    const esp = clampStat(Math.round((ref + alc) / 2), baseOvr);
    const vel = clampStat(
      parseIntOrNull(getRowField(csvP, "GK Speed", "goalkeeping_speed", "Sprint Speed", "sprint_speed")),
      45,
    );
    const sta = clampStat(
      parseIntOrNull(getRowField(csvP, "Stamina", "power_stamina", "stamina")),
      80,
    );
    return { alc, seg, esp, ref, pos, vel, sta };
  }

  if (csvP) {
    return {
      vel: clampStat(parseIntOrNull(getRowField(csvP, "PAC", "pace", "pac")), baseOvr),
      fin: clampStat(parseIntOrNull(getRowField(csvP, "SHO", "shooting", "sho")), baseOvr),
      pas: clampStat(parseIntOrNull(getRowField(csvP, "PAS", "passing", "pas")), baseOvr),
      dri: clampStat(parseIntOrNull(getRowField(csvP, "DRI", "dribbling", "dri")), baseOvr),
      def: clampStat(parseIntOrNull(getRowField(csvP, "DEF", "defending", "def")), baseOvr),
      fis: clampStat(parseIntOrNull(getRowField(csvP, "PHY", "physic", "phy")), baseOvr),
      sta: clampStat(parseIntOrNull(getRowField(csvP, "Stamina", "power_stamina", "stamina")), 78),
    };
  }

  return {
    vel: clampStat(baseOvr),
    fin: clampStat(baseOvr),
    pas: clampStat(baseOvr),
    dri: clampStat(baseOvr),
    def: clampStat(baseOvr),
    fis: clampStat(baseOvr),
    sta: 80,
  };
}

// Garante cobertura de lados (LD/LE/PD/PE) em qualquer elenco sincronizado:
// a função que faltar entra como aptidão secundária do jogador mais plausível
// do setor vizinho, preferindo o pé do lado certo. A posição principal nunca
// muda. Mesma ideia de ensureWideCoverage em build_tools/position_enrichment.js,
// em versão de runtime com os códigos internos (LD/LE/PD/PE).
const WIDE_COVERAGE_ROLES = ["LE", "LD", "PE", "PD"];
const WIDE_COVER_TIERS = {
  LE: [
    { from: ["LD"], foot: "Left" },
    { from: ["ZE", "ZD"], foot: "Left" },
    { from: ["PE", "ME"], foot: null },
    { from: ["LD"], foot: null },
    { from: ["ZE", "ZD", "VOL"], foot: null },
  ],
  LD: [
    { from: ["LE"], foot: "Right" },
    { from: ["ZE", "ZD"], foot: "Right" },
    { from: ["PD", "MD"], foot: null },
    { from: ["LE"], foot: null },
    { from: ["ZE", "ZD", "VOL"], foot: null },
  ],
  PE: [
    { from: ["PD"], foot: null },
    { from: ["CA", "SA", "MEI"], foot: "Left" },
    { from: ["CA", "SA", "MEI"], foot: null },
    { from: ["MC", "LE"], foot: null },
  ],
  PD: [
    { from: ["PE"], foot: null },
    { from: ["CA", "SA", "MEI"], foot: "Right" },
    { from: ["CA", "SA", "MEI"], foot: null },
    { from: ["MC", "LD"], foot: null },
  ],
};

function footSideOf(player) {
  const foot = String(player?.foot || "").toLowerCase();
  if (foot.includes("ambidest") || foot === "both") return "Both";
  if (foot.includes("left") || foot.includes("canhot")) return "Left";
  if (foot.includes("right") || foot.includes("destro")) return "Right";
  const main = player?.aptitude?.[0];
  return main === "LE" || main === "PE" || main === "ME" ? "Left" : "Right";
}

export function ensureWideCoveragePlayers(players) {
  const list = Array.isArray(players) ? players : [];
  const covers = (role) =>
    list.some((p) => p && Array.isArray(p.aptitude) && p.aptitude.includes(role));
  const used = new Set();
  const added = [];
  for (const role of WIDE_COVERAGE_ROLES) {
    if (covers(role)) continue;
    let pick = null;
    for (const tier of WIDE_COVER_TIERS[role]) {
      const pool = list
        .filter(
          (p) =>
            p &&
            !used.has(p) &&
            Array.isArray(p.aptitude) &&
            p.aptitude.length > 0 &&
            tier.from.includes(p.aptitude[0]),
        )
        .filter((p) => !tier.foot || footSideOf(p) === tier.foot || footSideOf(p) === "Both")
        .sort(
          (a, b) =>
            (b.ovr ?? b.rating ?? 0) - (a.ovr ?? a.rating ?? 0) ||
            String(a.name || "").localeCompare(String(b.name || "")),
        );
      if (pool.length > 0) {
        pick = pool[0];
        break;
      }
    }
    if (!pick) continue;
    pick.aptitude = [...pick.aptitude.filter((a) => a !== role), role];
    used.add(pick);
    added.push({ role, name: pick.name, from: pick.aptitude[0] });
  }
  return added;
}

function finalizeSquadOrdering(players) {
  const sorted = [...players].sort((a, b) => (b.ovr || 0) - (a.ovr || 0));
  const usedNumbers = new Set();
  const mainPosOf = (p) => {
    const pos = p?.aptitude?.[0] || "MC";
    return pos === "GL" ? "GOL" : pos;
  };
  const hasPos = (p, targets) =>
    Array.isArray(p?.aptitude) &&
    p.aptitude.some((pos) => targets.includes(pos === "GL" ? "GOL" : pos));
  const starterIds = new Set();
  const pickOne = (primaryList, fallbackList = primaryList) => {
    const exact = sorted.find(
      (p) => !starterIds.has(p.id) && primaryList.includes(mainPosOf(p)),
    );
    if (exact) {
      starterIds.add(exact.id);
      return true;
    }
    const secondary = sorted.find(
      (p) => !starterIds.has(p.id) && hasPos(p, fallbackList),
    );
    if (secondary) {
      starterIds.add(secondary.id);
      return true;
    }
    return false;
  };

  // Monta um XI titular balanceado (1 GOL, 4 defensores, 3 meios, 3 atacantes)
  pickOne(["GOL"]);
  pickOne(["LE"], ["LE", "ME", "ZE"]);
  pickOne(["LD"], ["LD", "MD", "ZD"]);
  pickOne(["ZE"], ["ZE", "ZD"]);
  pickOne(["ZD"], ["ZD", "ZE"]);
  pickOne(["VOL"], ["VOL", "MC"]);
  pickOne(["MC"], ["MC", "VOL", "MEI", "ME", "MD"]);
  pickOne(["MEI", "MC", "ME", "MD"], ["MEI", "MC", "VOL", "ME", "MD", "SA"]);
  pickOne(["PE", "ME"], ["PE", "ME", "SA", "PD"]);
  pickOne(["PD", "MD"], ["PD", "MD", "SA", "PE"]);
  pickOne(["CA", "SA"], ["CA", "SA", "PE", "PD"]);

  // Completa vagas remanescentes com os melhores atletas de linha (e só por último goleiros)
  for (const p of sorted) {
    if (starterIds.size >= 11) break;
    if (!starterIds.has(p.id) && mainPosOf(p) !== "GOL") {
      starterIds.add(p.id);
    }
  }
  for (const p of sorted) {
    if (starterIds.size >= 11) break;
    starterIds.add(p.id);
  }

  let captainAssigned = false;
  const finalized = sorted.map((p, idx) => {
    let num = parseInt(p.number, 10);
    if (!Number.isFinite(num) || num <= 0 || usedNumbers.has(num)) {
      num = idx + 1;
      while (usedNumbers.has(num)) num++;
    }
    usedNumbers.add(num);

    const isStarter = starterIds.has(p.id);
    const isCaptain = isStarter && !captainAssigned;
    if (isCaptain) captainAssigned = true;

    return normalizePlayer({
      ...p,
      id: idx + 1,
      number: num,
      status: isStarter ? "titular" : "reserva",
      captain: isCaptain,
    });
  });
  organizeSquadGroups(finalized);
  return finalized;
}

export { finalizeSquadOrdering };

/**
 * Busca elenco gratuito no TheSportsDB (sem necessidade de chave privada).
 */
export async function fetchSquadFromTheSportsDB(teamName) {
  if (!teamName) throw new Error("Nome do time inválido.");

  const searchRes = await fetch(
    `${THESPORTSDB_BASE}/searchteams.php?t=${encodeURIComponent(teamName)}`,
  );
  if (!searchRes.ok) {
    throw new Error(`TheSportsDB indisponível (HTTP ${searchRes.status}).`);
  }
  const searchData = await searchRes.json();
  const soccerTeams = (searchData?.teams || []).filter(
    (t) => !t.strSport || String(t.strSport).toLowerCase() === "soccer",
  );
  if (soccerTeams.length === 0) {
    throw new Error(`Time "${teamName}" não encontrado no TheSportsDB.`);
  }

  const targetNorm = normText(teamName);
  const targetCore = normalizeClubLookupKey(teamName, true);
  const teamObj =
    soccerTeams.find((t) => normText(t.strTeam) === targetNorm) ||
    soccerTeams.find((t) => normalizeClubLookupKey(t.strTeam, true) === targetCore) ||
    soccerTeams.find((t) => {
      const cand = normalizeClubLookupKey(t.strTeam, true);
      return (
        cand.length >= 4 &&
        targetCore.length >= 4 &&
        (cand.includes(targetCore) || targetCore.includes(cand))
      );
    });
  if (!teamObj) {
    throw new Error(`Time "${teamName}" não corresponde aos resultados do TheSportsDB.`);
  }

  const playersRes = await fetch(
    `${THESPORTSDB_BASE}/lookup_all_players.php?id=${encodeURIComponent(teamObj.idTeam)}`,
  );
  if (!playersRes.ok) {
    throw new Error(`Falha ao carregar jogadores no TheSportsDB (HTTP ${playersRes.status}).`);
  }
  const playersData = await playersRes.json();
  const rawPlayers = playersData?.player || [];
  if (rawPlayers.length === 0) {
    throw new Error(`Nenhum jogador encontrado para "${teamObj.strTeam}" no TheSportsDB.`);
  }

  const currentYear = new Date().getFullYear();
  return rawPlayers
    .filter((p) => p && p.strPlayer)
    .map((p) => {
      let age = 25;
      if (p.dateBorn && /^\d{4}/.test(p.dateBorn)) {
        const y = parseInt(p.dateBorn.slice(0, 4), 10);
        if (y > 1970 && y < currentYear) age = currentYear - y;
      }
      return {
        apiId: p.idPlayer || null,
        name: p.strPlayer.trim(),
        position: mapGenericPosition(p.strPosition),
        number: parseInt(p.strNumber, 10) || 0,
        age,
        nationality: p.strNationality || "INT",
        foot:
          String(p.strSide || "").toLowerCase() === "left"
            ? "Canhoto"
            : "Destro",
        rating: null,
      };
    });
}

function resolveEspnLeagueSlugs(leagueHint = "") {
  const ln = normText(leagueHint);
  const slugs = [];
  if (ln.includes("serie a") && (ln.includes("enilive") || ln.includes("ital") || ln.includes("tim"))) {
    slugs.push("ita.1");
  } else if (ln.includes("serie bkt") || ln.includes("serie b")) {
    slugs.push("ita.2");
  } else if (ln.includes("premier league") || ln.includes("barclays wsl")) {
    slugs.push(ln.includes("wsl") ? "eng.w.1" : "eng.1");
  } else if (ln.includes("championship")) {
    slugs.push("eng.2");
  } else if (ln.includes("league one")) {
    slugs.push("eng.3");
  } else if (ln.includes("league two")) {
    slugs.push("eng.4");
  } else if (ln.includes("laliga") || ln.includes("la liga") || ln.includes("liga f")) {
    slugs.push(ln.includes("hypermotion") ? "esp.2" : ln.includes("liga f") ? "esp.w.1" : "esp.1");
  } else if (ln.includes("bundesliga 2")) {
    slugs.push("ger.2");
  } else if (ln.includes("gpfbl") || ln.includes("frauen")) {
    slugs.push("ger.w.1");
  } else if (ln.includes("bundesliga")) {
    slugs.push("ger.1");
  } else if (ln.includes("ligue 1") || ln.includes("arkema")) {
    slugs.push(ln.includes("arkema") ? "fra.w.1" : "fra.1");
  } else if (ln.includes("ligue 2")) {
    slugs.push("fra.2");
  } else if (ln.includes("brasileir") || ln.includes("brazilian serie")) {
    slugs.push(ln.includes("serie b") ? "bra.2" : "bra.1");
  } else if (ln.includes("liga portugal")) {
    slugs.push("por.1");
  } else if (ln.includes("eredivisie")) {
    slugs.push("ned.1");
  } else if (ln.includes("jupiler") || ln.includes("pro league")) {
    slugs.push("bel.1");
  } else if (ln.includes("super lig")) {
    slugs.push("tur.1");
  } else if (ln.includes("scottish")) {
    slugs.push("sco.1");
  } else if (ln.includes("primera division") || ln.includes("liga profesional") || ln.includes("argentin")) {
    slugs.push("arg.1");
  } else if (ln.includes("nwsl")) {
    slugs.push("usa.nwsl");
  } else if (ln.includes("mls")) {
    slugs.push("usa.1");
  } else if (ln.includes("liga mx") || ln.includes("mexico")) {
    slugs.push("mex.1");
  } else if (ln.includes("roshn") || ln.includes("saudi")) {
    slugs.push("ksa.1");
  } else if (ln.includes("libertadores")) {
    slugs.push("conmebol.libertadores");
  } else if (ln.includes("sudamericana")) {
    slugs.push("conmebol.sudamericana");
  } else if (ln.includes("champions")) {
    slugs.push("uefa.champions");
  }

  const defaults = [
    "eng.1",
    "esp.1",
    "ita.1",
    "ger.1",
    "fra.1",
    "bra.1",
    "bra.2",
    "por.1",
    "ned.1",
    "arg.1",
    "usa.1",
  ];
  return [...new Set([...slugs, ...defaults])];
}

async function fetchEspnLeagueTeams(slug) {
  if (_espnLeagueTeamsCache.has(slug)) return _espnLeagueTeamsCache.get(slug);
  const res = await fetch(`${ESPN_SITE_BASE}/${encodeURIComponent(slug)}/teams?limit=100`);
  if (!res.ok) return [];
  const data = await res.json();
  const rawList =
    data?.sports?.[0]?.leagues?.[0]?.teams || data?.teams || [];
  const list = rawList
    .map((entry) => entry?.team || entry)
    .filter((t) => t && t.id && (t.displayName || t.name || t.shortDisplayName))
    .map((t) => ({
      id: String(t.id),
      slug,
      name: t.displayName || t.name || t.shortDisplayName,
      altNames: [t.displayName, t.name, t.shortDisplayName, t.nickname, t.abbreviation].filter(Boolean),
    }));
  _espnLeagueTeamsCache.set(slug, list);
  return list;
}

function matchEspnTeam(candidates, teamName) {
  const targetNorm = normText(teamName);
  const targetCore = normalizeClubLookupKey(teamName, true);
  if (!targetCore) return null;

  for (const cand of candidates) {
    const names = cand.altNames || [cand.name];
    if (names.some((n) => normText(n) === targetNorm)) return cand;
  }
  for (const cand of candidates) {
    const names = cand.altNames || [cand.name];
    if (names.some((n) => normalizeClubLookupKey(n, true) === targetCore)) return cand;
  }
  for (const cand of candidates) {
    const names = cand.altNames || [cand.name];
    if (
      targetCore.length >= 4 &&
      names.some((n) => {
        const nc = normalizeClubLookupKey(n, true);
        return nc.length >= 4 && (nc.includes(targetCore) || targetCore.includes(nc));
      })
    ) {
      return cand;
    }
  }
  return null;
}

/**
 * Busca elenco ao vivo via API pública da ESPN (CORS habilitado e sem API key).
 */
export async function fetchSquadFromESPN(teamName, leagueHint = "") {
  if (!teamName) throw new Error("Nome do time inválido.");

  const candidateSlugs = resolveEspnLeagueSlugs(leagueHint);
  let matchedTeam = null;

  // Se houver dica de liga, tenta primeiro a liga exata (1 única chamada)
  const initialLimit = leagueHint ? 1 : 6;
  for (const slug of candidateSlugs.slice(0, initialLimit)) {
    try {
      const teams = await fetchEspnLeagueTeams(slug);
      matchedTeam = matchEspnTeam(teams, teamName);
      if (matchedTeam) break;
    } catch {
      // ignora erro pontual de slug
    }
  }

  // Fallback: busca global de times na ESPN ou demais ligas principais
  if (!matchedTeam) {
    try {
      const searchRes = await fetch(
        `${ESPN_SEARCH_BASE}?query=${encodeURIComponent(teamName)}&limit=8&type=team`,
      );
      if (searchRes.ok) {
        const searchJson = await searchRes.json();
        const items = searchJson?.items || [];
        const soccerItems = items
          .filter((it) => String(it?.sport || "").toLowerCase() === "soccer")
          .map((it) => ({
            id: String(it.id),
            slug: it.league || "all",
            name: it.displayName || it.name || "",
            altNames: [it.displayName, it.name, it.abbreviation].filter(Boolean),
          }));
        matchedTeam = matchEspnTeam(soccerItems, teamName);
      }
    } catch {
      // ignora falha de busca global
    }
  }

  if (!matchedTeam) {
    for (const slug of candidateSlugs.slice(initialLimit)) {
      try {
        const teams = await fetchEspnLeagueTeams(slug);
        matchedTeam = matchEspnTeam(teams, teamName);
        if (matchedTeam) break;
      } catch {
        // continua
      }
    }
  }

  if (!matchedTeam) {
    throw new Error(`Time "${teamName}" não encontrado na ESPN.`);
  }

  const rosterUrl = `${ESPN_SITE_BASE}/${encodeURIComponent(matchedTeam.slug)}/teams/${encodeURIComponent(matchedTeam.id)}/roster`;
  const rosterRes = await fetch(rosterUrl);
  if (!rosterRes.ok) {
    throw new Error(`ESPN indisponível (HTTP ${rosterRes.status}).`);
  }
  const rosterJson = await rosterRes.json();

  const rawGroups = Array.isArray(rosterJson?.athletes) ? rosterJson.athletes : [];
  const flatAthletes = [];
  for (const entry of rawGroups) {
    if (!entry) continue;
    if (Array.isArray(entry.items)) {
      flatAthletes.push(...entry.items);
    } else {
      flatAthletes.push(entry);
    }
  }

  if (flatAthletes.length === 0) {
    throw new Error(`Nenhum jogador encontrado para "${matchedTeam.name}" na ESPN.`);
  }

  const readEspnStat = (athlete, categoryName, statName) => {
    const cats = athlete?.statistics?.splits?.categories;
    if (!Array.isArray(cats)) return 0;
    const cat = cats.find((c) => c?.name === categoryName);
    const st = cat?.stats?.find((s) => s?.name === statName);
    const val = Number(st?.value);
    return Number.isFinite(val) ? val : 0;
  };

  return flatAthletes
    .filter((a) => a && (a.fullName || a.displayName || a.shortName))
    .map((a) => {
      const posRaw =
        a.position?.displayName || a.position?.name || a.position?.abbreviation || "MC";
      const ageNum = parseInt(a.age, 10);
      return {
        apiId: a.id || null,
        name: String(a.fullName || a.displayName || a.shortName).trim(),
        position: mapGenericPosition(posRaw),
        number: parseInt(a.jersey, 10) || 0,
        age: Number.isFinite(ageNum) && ageNum >= 15 && ageNum <= 48 ? ageNum : 25,
        nationality: a.citizenship || a.citizenshipCountry?.abbreviation || a.flag?.alt || "INT",
        foot: null,
        rating: null,
        appearances: readEspnStat(a, "general", "appearances"),
        subIns: readEspnStat(a, "general", "subIns"),
        goals: readEspnStat(a, "offensive", "totalGoals"),
        assists: readEspnStat(a, "offensive", "goalAssists"),
        saves: readEspnStat(a, "goalKeeping", "saves"),
      };
    });
}

async function fetchSquadFromAPIFootball(teamName, apiKey) {
  const headers = { "x-apisports-key": apiKey };
  const teamRes = await fetch(
    `${API_FOOTBALL_BASE}/teams?search=${encodeURIComponent(teamName)}`,
    { headers },
  );
  if (!teamRes.ok) {
    throw new Error(`API-Football retornou HTTP ${teamRes.status}.`);
  }
  const teamData = await teamRes.json();
  if (teamData?.errors && Object.keys(teamData.errors).length > 0) {
    throw new Error(Object.values(teamData.errors).join("; "));
  }
  const teamId = teamData?.response?.[0]?.team?.id;
  if (!teamId) {
    throw new Error(`Time "${teamName}" não encontrado na API-Football.`);
  }

  dbgToast("Baixando elenco da API-Football...", "#00ff88");
  const squadRes = await fetch(`${API_FOOTBALL_BASE}/players/squads?team=${teamId}`, {
    headers,
  });
  if (!squadRes.ok) {
    throw new Error(`Erro ao baixar elenco da API-Football (HTTP ${squadRes.status}).`);
  }
  const squadData = await squadRes.json();
  const players = squadData?.response?.[0]?.players || [];
  if (players.length === 0) {
    throw new Error("Nenhum jogador retornado pela API-Football.");
  }

  const currentYear = new Date().getFullYear();
  const candidateSeasons = [currentYear, currentYear - 1, currentYear - 2];
  let playerStats = [];

  for (const season of candidateSeasons) {
    dbgToast(`Analisando performance (${season})...`, "#00aaff");
    const seasonStats = [];
    for (let page = 1; page <= 2; page++) {
      const statsRes = await fetch(
        `${API_FOOTBALL_BASE}/players?team=${teamId}&season=${season}&page=${page}`,
        { headers },
      );
      if (!statsRes.ok) break;
      const statsData = await statsRes.json();
      const batch = statsData?.response || [];
      if (batch.length === 0) break;
      seasonStats.push(...batch);
      if (batch.length < 20) break;
    }
    if (seasonStats.length > 0) {
      playerStats = seasonStats;
      break;
    }
  }

  const ratingMap = {};
  const nationMap = {};
  playerStats.forEach((item) => {
    const pId = item?.player?.id;
    if (!pId) return;
    const rating = item.statistics?.[0]?.games?.rating;
    if (rating && rating !== "null") {
      const parsed = parseFloat(rating);
      if (Number.isFinite(parsed)) ratingMap[pId] = parsed;
    }
    if (item.player?.nationality) {
      nationMap[pId] = item.player.nationality;
    }
  });

  return players.map((p) => ({
    apiId: p.id,
    name: p.name,
    position: mapGenericPosition(p.position),
    number: p.number || 0,
    age: p.age || 25,
    nationality: nationMap[p.id] || "INT",
    foot: null,
    rating: ratingMap[p.id] ?? null,
  }));
}

async function loadLocalCsvCandidates() {
  if (!_csvCachePromise) {
    _csvCachePromise = (async () => {
      try {
        const csvRes = await fetch("./all_players.csv", { cache: "no-store" });
        if (!csvRes.ok) return [];
        const csvText = await csvRes.text();
        return parseCSVText(csvText);
      } catch (err) {
        console.warn("Não foi possível carregar all_players.csv:", err);
        return [];
      }
    })();
  }
  return _csvCachePromise;
}

function mapSqliteRowToCsvShape(row) {
  if (!row) return null;
  return {
    Name: row.name,
    OVR: row.ovr,
    Position: row.position,
    "Alternative positions": row.alt_positions,
    Nation: row.nation,
    Team: row.team,
    League: row.league,
    Age: row.age,
    "Preferred foot": row.foot,
    "play style": row.playstyles,
    PAC: row.pac,
    SHO: row.sho,
    PAS: row.pas,
    DRI: row.dri,
    DEF: row.def,
    PHY: row.phy,
    Stamina: row.stamina,
    Acceleration: row.acceleration,
    "Sprint Speed": row.sprint_speed,
    Positioning: row.positioning,
    Finishing: row.finishing,
    "Shot Power": row.shot_power,
    "Long Shots": row.long_shots,
    Volleys: row.volleys,
    Penalties: row.penalties,
    Vision: row.vision,
    Crossing: row.crossing,
    "Free Kick Accuracy": row.fk_acc,
    "Short Passing": row.short_passing,
    "Long Passing": row.long_passing,
    Curve: row.curve,
    Dribbling: row.dri,
    Agility: row.agility,
    Balance: row.balance,
    Reactions: row.reactions,
    "Ball Control": row.ball_control,
    Composure: row.composure,
    Interceptions: row.interceptions,
    "Heading Accuracy": row.heading_acc,
    "Def Awareness": row.def_aware,
    "Standing Tackle": row.stand_tackle,
    "Sliding Tackle": row.slide_tackle,
    Jumping: row.jumping,
    Strength: row.strength,
    Aggression: row.aggression,
    "GK Diving": row.gk_diving,
    "GK Handling": row.gk_handling,
    "GK Kicking": row.gk_kicking,
    "GK Positioning": row.gk_positioning,
    "GK Reflexes": row.gk_reflexes,
  };
}

function lookupInSqlite(db, playerName, context = {}) {
  if (!db || !playerName) return null;
  try {
    const hasNormCol = db
      .prepare("PRAGMA table_info(players)")
      .all()
      .some((c) => c.name === "name_norm");

    const targetNorm = normText(playerName);
    if (!targetNorm) return null;
    const parts = targetNorm.split(" ").filter(Boolean);
    const lastToken = parts[parts.length - 1] || "";
    const byId = new Map();

    const addRows = (rows) => {
      for (const r of rows || []) {
        if (r && r.id !== undefined && !byId.has(r.id)) {
          byId.set(r.id, r);
        }
      }
    };

    if (hasNormCol) {
      addRows(db.prepare("SELECT * FROM players WHERE name_norm = ? LIMIT 25").all(targetNorm));
      if (lastToken.length >= 3) {
        addRows(db.prepare("SELECT * FROM players WHERE name_norm LIKE ? LIMIT 50").all(`%${lastToken}%`));
      }
    } else {
      addRows(db.prepare("SELECT * FROM players WHERE LOWER(name) = LOWER(?) LIMIT 25").all(playerName));
      if (lastToken.length >= 3) {
        addRows(db.prepare("SELECT * FROM players WHERE LOWER(name) LIKE ? LIMIT 50").all(`%${lastToken}%`));
      }
    }

    if (context.teamName) {
      const teamTokens = normText(context.teamName).split(" ").filter((t) => t.length >= 3);
      if (teamTokens.length > 0) {
        addRows(
          db.prepare("SELECT * FROM players WHERE LOWER(team) LIKE ? LIMIT 50").all(`%${teamTokens[0]}%`),
        );
      }
    }

    const mappedCandidates = Array.from(byId.values())
      .map(mapSqliteRowToCsvShape)
      .filter(Boolean);

    return matchPlayerRecord(
      playerName,
      mappedCandidates,
      context.teamName || "",
      context.preferredPos || "",
      context,
    );
  } catch {
    return null;
  }
}

export function estimateApiNativePlayerOvr(p, safeTeamOvr) {
  const realRating = Number(p.rating);
  // Só trata como nota de jogo (0–10); evita saturar no teto se a API devolver OVR (ex.: 70–90)
  if (Number.isFinite(realRating) && realRating > 0 && realRating <= 10) {
    return Math.max(
      55,
      Math.min(
        Math.min(90, safeTeamOvr + 4),
        Math.round(safeTeamOvr - 2 + (realRating - 6.8) * 6),
      ),
    );
  }
  const apps = Number(p.appearances) || 0;
  const subIns = Number(p.subIns) || 0;
  const starts = Math.max(0, apps - subIns);
  const goals = Number(p.goals) || 0;
  const assists = Number(p.assists) || 0;
  const saves = Number(p.saves) || 0;
  const jersey = parseInt(p.number, 10) || 0;
  const ageNum = parseInt(p.age, 10) || 24;

  let delta = 0;
  if (starts >= 20) delta += 1;
  else if (starts >= 12) delta += 0;
  else if (apps >= 15) delta -= 1;
  else if (apps >= 6) delta -= 2;
  else if (apps >= 1) delta -= 3;
  else delta -= 5;

  if (goals + assists >= 14) delta += 2;
  else if (goals + assists >= 8) delta += 1;
  if (saves >= 35) delta += 1;
  if (jersey >= 1 && jersey <= 11 && apps >= 5) delta += 1;

  if (ageNum <= 19) delta -= 3;
  else if (ageNum <= 21) delta -= 2;
  else if (ageNum <= 23) delta -= 1;
  else if (ageNum >= 35) delta -= 2;

  const nameHash = Array.from(String(p.name || "")).reduce(
    (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 997,
    0,
  );
  delta += (nameHash % 5) - 2; // variação natural -2..+2

  const minCap = Math.max(55, safeTeamOvr - 12);
  const maxCap = Math.min(90, safeTeamOvr + 4);
  return Math.max(minCap, Math.min(maxCap, Math.round(safeTeamOvr + delta)));
}

function normalizeApiNativeSquadOvrs(players, safeTeamOvr) {
  if (!Array.isArray(players) || players.length < 11) return players;
  const top11 = [...players].sort((a, b) => (b.ovr || 0) - (a.ovr || 0)).slice(0, 11);
  const avgTop = top11.reduce((s, p) => s + (p.ovr || safeTeamOvr), 0) / top11.length;
  const uniqueTop = new Set(top11.map((p) => p.ovr)).size;
  const shift = Math.abs(avgTop - safeTeamOvr) > 2 ? Math.round(safeTeamOvr - avgTop) : 0;
  if (shift === 0 && uniqueTop >= 3) return players;

  players.forEach((p) => {
    let nextOvr = (p.ovr || safeTeamOvr) + shift;
    if (uniqueTop < 3) {
      const h = Array.from(String(p.name || "")).reduce(
        (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 997,
        0,
      );
      nextOvr += (h % 5) - 2;
    }
    nextOvr = Math.max(55, Math.min(92, Math.round(nextOvr)));
    p.ovr = nextOvr;
    p.rating = nextOvr;
    p.stats = buildPlayerStats(null, p.aptitude, nextOvr);
    p.detailedStats = buildCanonicalDetailedStats(null, nextOvr);
  });
  return players;
}

/**
 * Sincroniza o elenco de um time via API-Football (se houver chave) ou
 * TheSportsDB (gratuito), enriquecendo atributos com SQLite/CSV locais.
 * @param {string} teamName Nome do clube
 * @param {number} baseTeamOvr OVR médio de referência do clube
 * @param {{ forceFree?: boolean, allowFallback?: boolean }} options
 */
export async function syncSquadWithAPI(teamName, baseTeamOvr = 75, options = {}) {
  const apiKey = getApiFootballKey();
  let resolvedLeague = options.league || "";
  if (!resolvedLeague) {
    try {
      const list = await Storage.getTeamsList();
      const targetCore = normalizeClubLookupKey(teamName, true);
      const found = (list || []).find(
        (t) =>
          normText(t?.name) === normText(teamName) ||
          normalizeClubLookupKey(t?.name || "", true) === targetCore,
      );
      if (found?.league) resolvedLeague = found.league;
    } catch {}
  }

  const skipEaBase =
    Boolean(options.skipEaCsv) || isApiNativeLeague(resolvedLeague);
  let rawPlayers = null;
  let usedSource = "ESPN Live API (Gratuito)";
  let lastFetchError = null;

  if (apiKey && options.forceFree !== true) {
    try {
      rawPlayers = await fetchSquadFromAPIFootball(teamName, apiKey);
      usedSource = "API-Football";
    } catch (apiErr) {
      if (options.allowFallback === false) {
        throw apiErr;
      }
      lastFetchError = apiErr;
      dbgToast("API-Football indisponível, tentando fontes gratuitas...", "#ffaa00");
    }
  }

  if (!rawPlayers) {
    if (skipEaBase) {
      try {
        dbgToast("Conectando à API nativa da ESPN...", "#00aaff");
        rawPlayers = await fetchSquadFromESPN(teamName, resolvedLeague);
        usedSource = "ESPN Live API (Gratuito)";
      } catch (espnErr) {
        lastFetchError = espnErr;
        try {
          dbgToast("Tentando TheSportsDB...", "#00aaff");
          rawPlayers = await fetchSquadFromTheSportsDB(teamName);
          usedSource = "TheSportsDB (Gratuito)";
        } catch (tsdbErr) {
          lastFetchError = tsdbErr;
        }
      }
    } else {
      try {
        dbgToast("Buscando elenco gratuito...", "#00aaff");
        rawPlayers = await fetchSquadFromTheSportsDB(teamName);
        usedSource = "TheSportsDB (Gratuito)";
      } catch (tsdbErr) {
        lastFetchError = tsdbErr;
        try {
          dbgToast("Conectando à base ao vivo da ESPN...", "#00aaff");
          rawPlayers = await fetchSquadFromESPN(teamName, resolvedLeague);
          usedSource = "ESPN Live API (Gratuito)";
        } catch (espnErr) {
          lastFetchError = espnErr;
        }
      }
    }
  }

  if (!rawPlayers && !skipEaBase && options.allowLocalFallback !== false) {
    const csvAll = await loadLocalCsvCandidates();
    const isFem = isFemaleLeague(resolvedLeague);
    const targetCore = normalizeClubLookupKey(teamName, true);
    const localMatched = csvAll.filter((row) => {
      const rTeam = getRowField(row, "Team", "club_name", "club", "team_name", "team");
      if (!rTeam) return false;
      const rLeague = getRowField(row, "League", "league_name", "league") || "";
      if (isFem !== isFemaleLeague(rLeague)) return false;
      return (
        normText(rTeam) === normText(teamName) ||
        normalizeClubLookupKey(rTeam, true) === targetCore
      );
    });
    const mappedLocal = localMatched
      .map((row, idx) => mapCsvRowToPlayer(row, idx, baseTeamOvr, true))
      .filter(Boolean);
    ensureWideCoveragePlayers(mappedLocal);
    if (mappedLocal.length >= 11 && mappedLocal.some((p) => p.aptitude?.[0] === "GOL")) {
      const localRes = finalizeSquadOrdering(mappedLocal);
      localRes.source = "Base Global EA FC (Local)";
      logWarn(
        "SYNC",
        `APIs online indisponíveis para "${teamName}" (${lastFetchError?.message || "offline"}); aplicado fallback local (${localRes.length} atletas).`,
      );
      return localRes;
    }
  }

  if (!rawPlayers) {
    throw lastFetchError || new Error(`Não foi possível obter o elenco de "${teamName}".`);
  }

  let db = null;
  let csvPlayers = [];

  try {
    let positionCsvPlayers = [];
    if (!skipEaBase) {
      const isElectron =
        typeof process !== "undefined" && process.versions && process.versions.electron;
      if (isElectron && typeof require === "function") {
        try {
          const Database = require("better-sqlite3");
          const path = require("path");
          const dbPath = path.join(process.cwd(), "database", "players.db");
          db = new Database(dbPath, { readonly: true });
          dbgToast("Conectado ao Banco de Dados SQLite", "#00ff88");
        } catch (dbErr) {
          console.warn("Erro ao abrir SQLite, tentando fallback CSV:", dbErr);
        }
      }

      if (!db) {
        csvPlayers = await loadLocalCsvCandidates();
      }
      positionCsvPlayers = csvPlayers;
    } else {
      // API nativa: a base local entra SOMENTE como fonte da posição
      // detalhada (matcher por nome+clube). OVR, atributos, idade e o
      // elenco continuam vindo da API — nada de stats/OVR do CSV aqui.
      positionCsvPlayers = await loadLocalCsvCandidates();
    }

    const safeTeamOvr = Math.max(60, Math.min(90, Number(baseTeamOvr) || 75));
    let matchedCount = 0;
    let positionMatchedCount = 0;
    const unmatchedLogs = [];

    const isFem = isFemaleLeague(resolvedLeague);
    const enriched = rawPlayers.map((p, index) => {
      const matchMeta = {
        nationality: p.nationality,
        age: p.age,
        isFemale: isFem,
        teamName,
        preferredPos: p.position,
      };
      const csvP = skipEaBase
        ? null
        : db
          ? lookupInSqlite(db, p.name, matchMeta)
          : matchPlayerRecord(p.name, csvPlayers, teamName, p.position, matchMeta);
      // No modo API nativa, a linha da base local vale só para a posição
      // detalhada (aptitude); csvP continua null para OVR/atributos/idade.
      const csvPositionRow = skipEaBase
        ? matchPlayerRecord(p.name, positionCsvPlayers, teamName, p.position, matchMeta)
        : csvP;
      if (skipEaBase && csvPositionRow) positionMatchedCount++;

      const realRating = Number(p.rating);
      const csvOvr = csvP
        ? parseIntOrNull(getRowField(csvP, "OVR", "overall", "ovr"))
        : null;

      let baseOvr;
      const ageNum = parseInt(p.age, 10) || 22;
      if (skipEaBase) {
        baseOvr = estimateApiNativePlayerOvr(p, safeTeamOvr);
      } else if (csvOvr !== null && csvOvr > 0) {
        matchedCount++;
        baseOvr =
          Number.isFinite(realRating) && realRating > 0
            ? Math.round(csvOvr + Math.max(-4, Math.min(4, (realRating - 6.8) * 3)))
            : csvOvr;
      } else if (Number.isFinite(realRating) && realRating > 0 && realRating <= 10) {
        baseOvr = Math.max(
          60,
          Math.min(Math.min(90, safeTeamOvr + 4), Math.round(safeTeamOvr - 4 + (realRating - 6.8) * 8)),
        );
        unmatchedLogs.push(`${p.name} (nota ${realRating.toFixed(2).replace(".", ",")} → OVR ${baseOvr})`);
      } else {
        const nameHash = Array.from(String(p.name || "")).reduce(
          (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 997,
          0,
        );
        const jitter = (nameHash % 5) - 2;
        if (ageNum <= 19) {
          baseOvr = Math.max(56, Math.min(66, safeTeamOvr - 13 + jitter));
        } else if (ageNum <= 21) {
          baseOvr = Math.max(58, Math.min(70, safeTeamOvr - 9 + jitter));
        } else {
          baseOvr = Math.max(60, Math.min(75, safeTeamOvr - 4 + jitter));
        }
        unmatchedLogs.push(`${p.name} (${ageNum}a, sem nota → OVR ${baseOvr})`);
      }
      baseOvr = Math.max(45, Math.min(99, baseOvr));

      let aptitudes;
      const positionRow = csvP || csvPositionRow;
      if (positionRow) {
        const rawPos = getRowField(positionRow, "Position", "player_positions", "position") || "";
        const primary = parsePosList(rawPos);
        if (primary.length === 0) primary.push("MC");
        if (primary[0] === "GOL") {
          aptitudes = ["GOL"];
        } else {
          const altPosStr =
            getRowField(positionRow, "Alternative positions", "alternative_positions", "alt_positions") || "";
          const altPos = parsePosList(altPosStr);
          aptitudes = expandAptitudes([...new Set([...primary, ...altPos])]);
        }
      } else {
        const apiPos = p.position || "MC";
        if (apiPos === "GOL") {
          aptitudes = ["GOL"];
        } else {
          const initial = [apiPos];
          const num = p.number || 0;
          if (apiPos === "ZE" && [2, 3, 6, 12, 13, 16].includes(num)) initial.push("LE", "LD");
          else if (apiPos === "CA" && [7, 11, 17, 20, 27].includes(num)) initial.push("PE", "PD", "SA");
          else if (apiPos === "MC" && [8, 10, 21, 23].includes(num)) initial.push("MEI");
          aptitudes = expandAptitudes(initial);
        }
      }

      // A ESPN não informa o pé: sem CSV, sorteia de forma estável pelo nome
      // (laterais/pontas esquerdos tendem a canhotos) em vez de todos destros.
      const inferredFoot = (() => {
        const roll =
          Array.from(String(p.name || "")).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 1000, 7) / 1000;
        const main = aptitudes[0];
        const leftShare =
          main === "LE" || main === "PE" || main === "ME"
            ? 0.7
            : main === "ZE" || main === "ZD"
              ? 0.3
              : main === "GOL"
                ? 0.15
                : 0.22;
        return roll < leftShare ? "Left" : "Right";
      })();
      const footRaw =
        getRowField(csvP, "Preferred foot", "preferred_foot", "foot") || p.foot || inferredFoot;
      const weakFoot = parseIntOrNull(getRowField(csvP, "Weak foot", "weak_foot", "weakfoot")) || 0;
      const skillMoves = parseIntOrNull(getRowField(csvP, "Skill moves", "skill_moves", "skillmoves")) || 0;
      const foot =
        weakFoot >= 5 || String(footRaw || "").toLowerCase().includes("ambidestr")
          ? "Ambidestro"
          : footRaw && (String(footRaw).toLowerCase().includes("left") || String(footRaw).toLowerCase().includes("canhot"))
            ? "Canhoto"
            : "Destro";

      if (aptitudes[0] === "ZE" && aptitudes.includes("ZD") && foot === "Destro") {
        aptitudes = ["ZD", "ZE", ...aptitudes.filter((a) => a !== "ZE" && a !== "ZD")];
      } else if (aptitudes[0] === "ZD" && aptitudes.includes("ZE") && (foot === "Canhoto" || foot === "Ambidestro")) {
        aptitudes = ["ZE", "ZD", ...aptitudes.filter((a) => a !== "ZE" && a !== "ZD")];
      }

      const playstylesRaw = getRowField(csvP, "play style", "play_style", "playstyles") || "";
      const playstyles = playstylesRaw
        ? String(playstylesRaw)
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : aptitudes.includes("GOL")
          ? ["Goleiro Defensivo"]
          : ["Meia Versátil"];

      const ageVal = csvP
        ? parseIntOrNull(getRowField(csvP, "Age", "age")) || p.age || 25
        : p.age || 25;

      const csvName = getRowField(csvP, "Name", "short_name", "name");
      const finalName = csvName && normText(csvName) === normText(p.name) ? csvName : p.name;
      const finalNationality =
        p.nationality && p.nationality !== "INT"
          ? p.nationality
          : getRowField(csvP, "Nation", "nationality_name", "nationality") || "INT";

      return {
        id: index + 1,
        apiId: p.apiId,
        number: p.number || 0,
        name: finalName,
        ovr: baseOvr,
        rating: baseOvr,
        aptitude: aptitudes,
        age: ageVal,
        foot,
        ...(weakFoot >= 1 && weakFoot <= 5 ? { weakFoot } : {}),
        ...(skillMoves >= 1 && skillMoves <= 5 ? { skillMoves } : {}),
        nationality: finalNationality,
        playstyles,
        stats: buildPlayerStats(csvP, aptitudes, baseOvr),
        detailedStats: buildCanonicalDetailedStats(csvP, baseOvr),
      };
    });

    if (skipEaBase) {
      normalizeApiNativeSquadOvrs(enriched, safeTeamOvr);
    }
    const wideAdded = ensureWideCoveragePlayers(enriched);
    const result = finalizeSquadOrdering(enriched);
    result.source = skipEaBase
      ? usedSource.includes("ESPN")
        ? "ESPN (API Nativa)"
        : `${usedSource} (API Nativa)`
      : usedSource;

    logInfo(
      "SYNC",
      skipEaBase
        ? `Sincronizado "${teamName}" em modo API Nativa via ${result.source}: ${rawPlayers.length} atletas (posição detalhada da base local em ${positionMatchedCount} casamentos; OVR/atributos da API)`
        : `Sincronizado "${teamName}" via ${usedSource}: ${rawPlayers.length} atletas (${matchedCount} casados no CSV [${csvPlayers.length} linhas], ${unmatchedLogs.length} em fallback)`,
    );
    if (wideAdded.length > 0) {
      logWarn(
        "SYNC",
        `Cobertura de lados (${teamName}): ${wideAdded.map((c) => `${c.role} para ${c.name}`).join(", ")} (secundária, principal mantida)`,
      );
    }
    if (unmatchedLogs.length > 0) {
      logWarn(
        "SYNC",
        `Atletas sem correspondência exata no CSV (${teamName}): ${unmatchedLogs.join(", ")}`,
      );
    }

    return result;
  } catch (error) {
    console.error("Erro no SquadSync:", error);
    throw error;
  } finally {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore close failure
      }
    }
  }
}

function mapCsvRowToPlayer(row, idx, baseTeamOvr = 75, shouldExpandAptitudes = false) {
  const name = getRowField(row, "Name", "short_name", "name", "player_name", "known_as");
  if (!name) return null;

  const ovr = clampStat(
    parseIntOrNull(getRowField(row, "OVR", "overall", "ovr")) ?? baseTeamOvr,
    baseTeamOvr,
  );
  const rawPos =
    getRowField(row, "Position", "player_positions", "positions", "position", "best_position") || "MC";
  const altPos =
    getRowField(row, "Alternative positions", "alternative_positions", "alt_positions") || "";

  const primaryList = parsePosList(rawPos);
  if (primaryList.length === 0) primaryList.push("MC");
  const altList = parsePosList(altPos);
  const baseApts =
    primaryList[0] === "GOL"
      ? ["GOL"]
      : [...new Set([...primaryList, ...altList])];
  const aptitudes =
    primaryList[0] === "GOL" || !shouldExpandAptitudes
      ? baseApts
      : expandAptitudes(baseApts);

  const footRaw = getRowField(row, "Preferred foot", "preferred_foot", "foot") || "Right";
  const weakFoot = parseIntOrNull(getRowField(row, "Weak foot", "weak_foot", "weakfoot")) || 0;
  const skillMoves = parseIntOrNull(getRowField(row, "Skill moves", "skill_moves", "skillmoves")) || 0;
  const foot =
    weakFoot >= 5 || String(footRaw || "").toLowerCase().includes("ambidestr")
      ? "Ambidestro"
      : String(footRaw).toLowerCase().includes("left") ||
          String(footRaw).toLowerCase().includes("canhot")
        ? "Canhoto"
        : "Destro";

  if (aptitudes[0] === "ZE" && aptitudes.includes("ZD") && foot === "Destro") {
    aptitudes.splice(0, aptitudes.length, "ZD", "ZE", ...aptitudes.filter((a) => a !== "ZE" && a !== "ZD"));
  } else if (aptitudes[0] === "ZD" && aptitudes.includes("ZE") && (foot === "Canhoto" || foot === "Ambidestro")) {
    aptitudes.splice(0, aptitudes.length, "ZE", "ZD", ...aptitudes.filter((a) => a !== "ZE" && a !== "ZD"));
  }

  const playstylesRaw = getRowField(row, "play style", "play_style", "playstyles") || "";
  const playstyles = playstylesRaw
    ? String(playstylesRaw)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  return {
    id: idx + 1,
    number: parseIntOrNull(getRowField(row, "club_jersey_number", "jersey_number", "number")) || 0,
    name,
    ovr,
    rating: ovr,
    aptitude: aptitudes,
    age: parseIntOrNull(getRowField(row, "Age", "age")) || 25,
    foot,
    ...(weakFoot >= 1 && weakFoot <= 5 ? { weakFoot } : {}),
    ...(skillMoves >= 1 && skillMoves <= 5 ? { skillMoves } : {}),
    nationality: getRowField(row, "Nation", "nationality_name", "nationality") || "INT",
    playstyles,
    stats: buildPlayerStats(row, aptitudes, ovr),
    detailedStats: buildCanonicalDetailedStats(row, ovr),
  };
}

/**
 * Converte um arquivo JSON ou CSV importado localmente pelo usuário
 * em uma lista normalizada de jogadores pronta para o FutDashboard.
 */
export function parseImportedSquadFile(text, fileName = "elenco.json", baseTeamOvr = 75) {
  const raw = String(text || "").trim();
  if (!raw) {
    throw new Error("O arquivo selecionado está vazio.");
  }

  const lowerName = String(fileName || "").toLowerCase();
  const looksLikeJson = lowerName.endsWith(".json") || raw.startsWith("{") || raw.startsWith("[");

  if (looksLikeJson) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("Arquivo JSON inválido.");
    }

    const list = Array.isArray(parsed) ? parsed : parsed?.squad;
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error("JSON sem lista válida de jogadores (esperado { squad: [...] } ou [...]).");
    }

    const normalized = list
      .filter((p) => p && typeof p === "object" && p.name)
      .map((p, idx) => {
        const ovr = clampStat(p.ovr ?? p.rating ?? baseTeamOvr, baseTeamOvr);
        const aptitudes = Array.isArray(p.aptitude) && p.aptitude.length > 0
          ? p.aptitude.map((pos) => (pos === "GL" ? "GOL" : pos))
          : ["MC"];
        return normalizePlayer({
          ...p,
          id: p.id || idx + 1,
          ovr,
          rating: p.rating || ovr,
          aptitude: aptitudes,
          stats: p.stats || buildPlayerStats(null, aptitudes, ovr),
          detailedStats: p.detailedStats || generateDefaultDetailedStats(ovr),
        });
      })
      .filter(Boolean);

    if (normalized.length === 0) {
      throw new Error("Nenhum jogador válido encontrado no JSON.");
    }
    return normalized;
  }

  // Modo CSV (EA FC / SoFIFA / FutDashboard)
  const rows = parseCSVText(raw);
  if (rows.length === 0) {
    throw new Error("Nenhuma linha de jogador encontrada no arquivo CSV.");
  }

  const mapped = rows
    .map((row, idx) => mapCsvRowToPlayer(row, idx, baseTeamOvr))
    .filter(Boolean);

  if (mapped.length === 0) {
    throw new Error("Não foi possível mapear jogadores do CSV. Verifique as colunas (Name/short_name, OVR/overall, Position).");
  }

  return finalizeSquadOrdering(mapped);
}

/**
 * Calcula o OVR médio do time titular a partir do elenco normalizado.
 */
export function computeSquadClubOvr(squadList, fallback = 75) {
  if (!Array.isArray(squadList) || squadList.length === 0) return fallback || 75;
  const starters = squadList.filter((p) => p && p.status === "titular");
  const base =
    starters.length >= 11
      ? starters.slice(0, 11)
      : [...squadList]
          .filter(Boolean)
          .sort((a, b) => (Number(b.ovr ?? b.rating) || 70) - (Number(a.ovr ?? a.rating) || 70))
          .slice(0, 11);
  if (base.length === 0) return fallback || 75;
  const sum = base.reduce((acc, p) => acc + (Number(p.ovr ?? p.rating) || fallback || 75), 0);
  return Math.max(45, Math.min(99, Math.round(sum / base.length)));
}

/**
 * Constrói um mapa { [teamFile]: { squad, ovr, name, source } } para todos os clubes
 * suportados pela base CSV/JSON importada ou pela base local all_players.csv.
 */
export async function buildGlobalSquadsFromDataset(
  teamsList = [],
  customFileText = null,
  customFileName = "",
  onProgress = null,
) {
  const customSquads = {};
  const list = Array.isArray(teamsList) ? teamsList : [];
  if (list.length === 0) {
    return { customSquads, updatedCount: 0, totalTeams: 0 };
  }

  const trimmed = customFileText ? String(customFileText).trim() : "";
  const lowerName = String(customFileName || "").toLowerCase();
  const isJsonPatch =
    trimmed &&
    (lowerName.endsWith(".json") || trimmed.startsWith("{") || trimmed.startsWith("["));

  if (isJsonPatch) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error("Arquivo de patch JSON inválido.");
    }
    const rawMap = parsed?.teams || parsed?.customSquads || parsed;
    if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) {
      throw new Error("Patch JSON global deve conter objeto { teams: { \"clube.json\": [...] } }.");
    }

    const byFile = new Map(list.map((t) => [t.file, t]));
    const byName = new Map(list.map((t) => [normalizeClubLookupKey(t.name), t]));
    const entries = Object.entries(rawMap);
    let updatedCount = 0;

    entries.forEach(([key, payload], idx) => {
      const team = byFile.get(key) || byName.get(normalizeClubLookupKey(key));
      if (!team) return;
      const arr = Array.isArray(payload) ? payload : payload?.squad;
      if (!Array.isArray(arr) || arr.length === 0) return;
      const normalized = parseImportedSquadFile(JSON.stringify(arr), `${team.file}`, team.ovr || 75);
      ensureWideCoveragePlayers(normalized);
      const finalized = finalizeSquadOrdering(normalized);
      customSquads[team.file] = {
        squad: finalized,
        ovr: computeSquadClubOvr(finalized, team.ovr),
        name: team.name,
        source: "Patch Global JSON",
      };
      updatedCount++;
      if (onProgress && (idx % 10 === 0 || idx === entries.length - 1)) {
        onProgress({ current: idx + 1, total: entries.length, updatedCount, teamName: team.name });
      }
    });

    return { customSquads, updatedCount, totalTeams: list.length };
  }

  const csvRows = trimmed ? parseCSVText(trimmed) : await loadLocalCsvCandidates();
  if (!Array.isArray(csvRows) || csvRows.length === 0) {
    return { customSquads, updatedCount: 0, totalTeams: list.length };
  }

  // Indexação em uma passada respeitando modalidade (Masculino x Feminino)
  const exactMap = new Map();
  const cleanMap = new Map();

  for (const row of csvRows) {
    const teamRaw = getRowField(row, "Team", "club_name", "club", "team_name", "team");
    if (!teamRaw) continue;
    const leagueRaw = getRowField(row, "League", "league_name", "league") || "";
    const g = isFemaleLeague(leagueRaw) ? "F" : "M";
    const exactKey = `${g}:${normalizeClubLookupKey(teamRaw, false)}`;
    const cleanKey = `${g}:${normalizeClubLookupKey(teamRaw, true)}`;

    if (!exactMap.has(exactKey)) exactMap.set(exactKey, []);
    exactMap.get(exactKey).push(row);

    if (cleanKey !== exactKey) {
      if (!cleanMap.has(cleanKey)) cleanMap.set(cleanKey, []);
      cleanMap.get(cleanKey).push(row);
    }
  }

  let updatedCount = 0;
  for (let i = 0; i < list.length; i++) {
    const team = list[i];
    if (!trimmed && isApiNativeLeague(team.league || "")) {
      if (onProgress && (i % 25 === 0 || i === list.length - 1)) {
        onProgress({
          current: i + 1,
          total: list.length,
          updatedCount,
          teamName: team.name,
        });
      }
      continue;
    }
    const g = isFemaleLeague(team.league || "") ? "F" : "M";
    const exactKey = `${g}:${normalizeClubLookupKey(team.name, false)}`;
    const cleanKey = `${g}:${normalizeClubLookupKey(team.name, true)}`;

    let matchedRows = exactMap.get(exactKey);
    if (!matchedRows || matchedRows.length < 14) {
      const candidate = cleanMap.get(cleanKey);
      if (candidate && candidate.length >= 14) matchedRows = candidate;
    }

    if (matchedRows && matchedRows.length >= 14) {
      const mapped = matchedRows
        .map((row, idx) => mapCsvRowToPlayer(row, idx, team.ovr || 75, true))
        .filter(Boolean);
      const hasGk = mapped.some((p) => p.aptitude?.[0] === "GOL");
      if (mapped.length >= 14 && hasGk) {
        ensureWideCoveragePlayers(mapped);
        const ordered = finalizeSquadOrdering(mapped);
        customSquads[team.file] = {
          squad: ordered,
          ovr: computeSquadClubOvr(ordered, team.ovr),
          name: team.name,
          source: trimmed ? "Patch Global CSV" : "Base Global EA FC",
        };
        updatedCount++;
      }
    }

    if (onProgress && (i % 25 === 0 || i === list.length - 1)) {
      onProgress({
        current: i + 1,
        total: list.length,
        updatedCount,
        teamName: team.name,
      });
    }
  }

  return { customSquads, updatedCount, totalTeams: list.length };
}

const API_CLUB_CACHE_KEY = "fut_club_api_sync_v4";
const API_CLUB_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function readClubApiCache() {
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(API_CLUB_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeClubApiCache(cacheObj) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(API_CLUB_CACHE_KEY, JSON.stringify(cacheObj));
  } catch {
    // quota excedida: ignora cache silenciosamente
  }
}

/**
 * Sincroniza todos os clubes da liga do usuário via API online (com cache de 7 dias
 * e lote controlado), preenchendo antes o restante dos clubes pela base CSV global.
 */
export async function syncLeagueClubsWithAPI(
  leagueTeams = [],
  {
    onProgress = null,
    shouldCancel = null,
    includeGlobalCsvBase = true,
    allTeamsList = [],
  } = {},
) {
  let customSquads = {};
  if (includeGlobalCsvBase && Array.isArray(allTeamsList) && allTeamsList.length > 0) {
    const baseRes = await buildGlobalSquadsFromDataset(allTeamsList);
    customSquads = baseRes.customSquads || {};
  }

  const targets = Array.isArray(leagueTeams) ? leagueTeams : [];
  if (targets.length === 0) {
    return { customSquads, syncedCount: 0, totalLeagueTeams: 0 };
  }

  const cache = readClubApiCache();
  const now = Date.now();
  let cacheDirty = false;
  let syncedCount = 0;
  let done = 0;

  for (let i = 0; i < targets.length; i += 2) {
    if (shouldCancel?.()) break;
    const batch = targets.slice(i, i + 2);

    await Promise.all(
      batch.map(async (team) => {
        if (shouldCancel?.()) return;
        const cacheKey = `${isFemaleLeague(team.league || "") ? "F" : "M"}:${normText(team.name)}`;
        const cached = cache[cacheKey];

        if (
          cached &&
          Array.isArray(cached.squad) &&
          cached.squad.length >= 11 &&
          now - (cached.ts || 0) < API_CLUB_CACHE_TTL_MS
        ) {
          customSquads[team.file] = {
            squad: cached.squad,
            ovr: cached.ovr || computeSquadClubOvr(cached.squad, team.ovr),
            name: team.name,
            source: cached.source || "API Cache",
          };
          syncedCount++;
          done++;
          onProgress?.({ done, total: targets.length, teamName: team.name, syncedCount });
          return;
        }

        try {
          const players = await syncSquadWithAPI(team.name, team.ovr || 75, {
            league: team.league || "",
            skipEaCsv: isApiNativeLeague(team.league || ""),
            allowLocalFallback: false,
          });
          if (Array.isArray(players) && players.length >= 11) {
            const ovr = computeSquadClubOvr(players, team.ovr);
            const src = players.source || "API Online";
            customSquads[team.file] = {
              squad: players,
              ovr,
              name: team.name,
              source: src,
            };
            cache[cacheKey] = { squad: players, ovr, source: src, ts: Date.now() };
            cacheDirty = true;
            syncedCount++;
          }
        } catch (err) {
          logWarn("SYNC", `Fallback estático/CSV para ${team.name}: ${err.message}`);
        } finally {
          done++;
          onProgress?.({ done, total: targets.length, teamName: team.name, syncedCount });
        }
      }),
    );
  }

  if (cacheDirty) writeClubApiCache(cache);
  return { customSquads, syncedCount, totalLeagueTeams: targets.length };
}
