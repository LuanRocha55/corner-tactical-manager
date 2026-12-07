const fs = require("fs");
const path = require("path");
const { parseCSVLine, buildColumnIndex } = require("./gerador.js");

const DEFAULT_EA_ENDPOINT = "https://drop-api.ea.com/rating/ea-sports-fc";
const DEFAULT_LOCALE = "en";
const DEFAULT_LIMIT = 100;
const DEFAULT_DELAY_MS = 250;
const DEFAULT_RETRIES = 3;

const CANONICAL_HEADERS = [
  "",
  "Unnamed: 0",
  "Rank",
  "Name",
  "OVR",
  "PAC",
  "SHO",
  "PAS",
  "DRI",
  "DEF",
  "PHY",
  "Acceleration",
  "Sprint Speed",
  "Positioning",
  "Finishing",
  "Shot Power",
  "Long Shots",
  "Volleys",
  "Penalties",
  "Vision",
  "Crossing",
  "Free Kick Accuracy",
  "Short Passing",
  "Long Passing",
  "Curve",
  "Dribbling",
  "Agility",
  "Balance",
  "Reactions",
  "Ball Control",
  "Composure",
  "Interceptions",
  "Heading Accuracy",
  "Def Awareness",
  "Standing Tackle",
  "Sliding Tackle",
  "Jumping",
  "Stamina",
  "Strength",
  "Aggression",
  "Position",
  "Weak foot",
  "Skill moves",
  "Preferred foot",
  "Height",
  "Weight",
  "Alternative positions",
  "Age",
  "Nation",
  "League",
  "Team",
  "play style",
  "url",
  "GK Diving",
  "GK Handling",
  "GK Kicking",
  "GK Positioning",
  "GK Reflexes",
  "Gender",
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Escapa um valor conforme RFC-4180 para escrita em CSV separado por vírgula.
 */
function escapeCsvValue(val) {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function normalizeStatKey(key) {
  return String(key || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function unwrapStatValue(entry) {
  if (entry === null || entry === undefined) return undefined;
  if (typeof entry === "number" || typeof entry === "string") {
    return entry === "" ? undefined : entry;
  }
  if (typeof entry === "object") {
    if (entry.value !== undefined && entry.value !== null && entry.value !== "") {
      return entry.value;
    }
    if (entry.rating !== undefined && entry.rating !== null && entry.rating !== "") {
      return entry.rating;
    }
  }
  return undefined;
}

/**
 * Lê um atributo de `stats` suportando objeto ({ pac: { value: 97 } } ou { pac: 97 })
 * e array ([{ name: "pac", value: 97 }] ou [{ id: "pace", value: 97 }]), case-insensitive.
 */
function readStat(stats, ...keys) {
  if (!stats || keys.length === 0) return "";
  const normalizedTargets = keys.map(normalizeStatKey).filter(Boolean);

  if (Array.isArray(stats)) {
    const byKey = new Map();
    for (const entry of stats) {
      if (!entry || typeof entry !== "object") continue;
      const val = unwrapStatValue(entry);
      if (val === undefined) continue;
      const candidates = [entry.id, entry.name, entry.key, entry.label, entry.shortLabel];
      for (const c of candidates) {
        const nk = normalizeStatKey(c);
        if (nk && !byKey.has(nk)) byKey.set(nk, val);
      }
    }
    for (const target of normalizedTargets) {
      if (byKey.has(target)) return byKey.get(target);
    }
    return "";
  }

  if (typeof stats === "object") {
    const byKey = new Map();
    for (const [k, v] of Object.entries(stats)) {
      const nk = normalizeStatKey(k);
      if (!nk) continue;
      const val = unwrapStatValue(v);
      if (val !== undefined) byKey.set(nk, val);
    }
    for (const target of normalizedTargets) {
      if (byKey.has(target)) return byKey.get(target);
    }
  }

  return "";
}

/**
 * Calcula idade inteira a partir de YYYY-MM-DD, M/D/YYYY ou timestamp.
 */
function computeAgeFromBirthdate(birthdate, refDate = new Date()) {
  if (birthdate === null || birthdate === undefined || birthdate === "") return "";

  let birth;
  if (typeof birthdate === "number" && Number.isFinite(birthdate)) {
    birth = new Date(birthdate > 1e12 ? birthdate : birthdate * 1000);
  } else {
    const raw = String(birthdate).trim();
    const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    const slashMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (isoMatch) {
      birth = new Date(Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])));
    } else if (slashMatch) {
      birth = new Date(Date.UTC(Number(slashMatch[3]), Number(slashMatch[1]) - 1, Number(slashMatch[2])));
    } else {
      birth = new Date(raw);
    }
  }

  if (!birth || Number.isNaN(birth.getTime())) return "";

  const refYear = refDate.getUTCFullYear();
  const refMonth = refDate.getUTCMonth();
  const refDay = refDate.getUTCDate();
  let age = refYear - birth.getUTCFullYear();
  const mDiff = refMonth - birth.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && refDay < birth.getUTCDate())) {
    age--;
  }
  return age > 0 && age < 100 ? age : "";
}

function formatHeight(val) {
  if (val === null || val === undefined || val === "") return "";
  if (typeof val === "string" && /[a-z'"]/i.test(val.trim())) {
    return val.trim();
  }
  const cm = Number(val);
  if (!Number.isFinite(cm) || cm <= 0) return "";
  const totalInches = Math.round(cm / 2.54);
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches % 12;
  return `${Math.round(cm)}cm / ${feet}'${inches}"`;
}

function formatWeight(val) {
  if (val === null || val === undefined || val === "") return "";
  if (typeof val === "string" && /[a-z]/i.test(val.trim())) {
    return val.trim();
  }
  const kg = Number(val);
  if (!Number.isFinite(kg) || kg <= 0) return "";
  const lbs = Math.round(kg * 2.20462);
  return `${Math.round(kg)}kg / ${lbs}lb`;
}

function slugifyPlayerName(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatPreferredFoot(rawFoot) {
  if (rawFoot === 1 || rawFoot === "1") return "Right";
  if (rawFoot === 2 || rawFoot === "2") return "Left";
  const text = String(rawFoot || "").trim().toLowerCase();
  if (!text) return "";
  if (text.includes("left") || text.includes("canhot") || text === "l") return "Left";
  if (text.includes("right") || text.includes("destr") || text === "r") return "Right";
  return String(rawFoot).trim();
}

function extractPlayStyles(item) {
  const list = item?.playerAbilities || item?.playStyles || item?.playstyles;
  if (typeof list === "string") return list.trim();
  if (!Array.isArray(list) || list.length === 0) return "";

  const plus = [];
  const base = [];

  for (const entry of list) {
    if (!entry) continue;
    if (typeof entry === "string") {
      const clean = entry.trim();
      if (!clean) continue;
      if (clean.endsWith("+")) plus.push(clean);
      else base.push(clean);
      continue;
    }

    const label = String(entry.label || entry.name || entry.id || "").trim();
    if (!label) continue;
    const typeId = String(entry.type?.id || "").toLowerCase();
    const typeLabel = String(entry.type?.label || "");
    const isPlus =
      entry.isPlus === true ||
      typeId === "playstyleplus" ||
      typeId === "plus" ||
      typeLabel.includes("+") ||
      label.endsWith("+");

    const cleanLabel = label.replace(/\+$/, "");
    if (isPlus) {
      plus.push(`${cleanLabel}+`);
    } else {
      base.push(cleanLabel);
    }
  }

  return [...plus, ...base].join(", ");
}

function resolveGender(item) {
  if (!item) return "";
  const g = item.gender;
  if (g === undefined || g === null || g === "") return "";
  if (typeof g === "object") {
    if (g.id === 1 || g.id === "1") return "F";
    if (g.id === 0 || g.id === "0") return "M";
    const text = String(g.label || g.name || g.id || "").trim().toLowerCase();
    if (/female|women|fem|\bf\b/.test(text)) return "F";
    if (/male|men|masc|\bm\b/.test(text)) return "M";
    return "";
  }
  if (g === 1 || g === "1") return "F";
  if (g === 0 || g === "0") return "M";
  const text = String(g).trim().toLowerCase();
  if (/female|women|fem|^f$/.test(text)) return "F";
  if (/male|men|masc|^m$/.test(text)) return "M";
  return "";
}

function buildRowFromMap(index, record) {
  const values = {
    "": index,
    "Unnamed: 0": index,
    ...record,
  };
  return CANONICAL_HEADERS.map((h) => (values[h] !== undefined && values[h] !== null ? values[h] : ""));
}

function extractDirectTeamName(item) {
  return String(
    item?.team?.label ||
      item?.team?.name ||
      item?.team?.shortLabel ||
      item?.team?.displayName ||
      item?.club?.label ||
      item?.club?.name ||
      item?.teamName ||
      "",
  ).trim();
}

function extractTeamId(item) {
  const id = item?.team?.id ?? item?.teamId ?? item?.club?.id;
  if (id === undefined || id === null || id === "") return "";
  return String(id).trim();
}

/**
 * Extrai mapa (teamId -> nome) de respostas do endpoint /filters da EA.
 */
function extractTeamsFromFiltersPayload(payload) {
  const map = new Map();
  if (!payload || typeof payload !== "object") return map;

  const candidates = [
    payload.teams,
    payload.filters?.teams,
    payload.team,
    payload.data?.teams,
  ];

  for (const list of candidates) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      const id = entry.id ?? entry.value ?? entry.teamId;
      const label = String(
        entry.label || entry.name || entry.shortLabel || entry.displayName || "",
      ).trim();
      if (id !== undefined && id !== null && id !== "" && label) {
        map.set(String(id).trim(), label);
      }
    }
  }

  return map;
}

/**
 * Consulta `${endpoint}/filters` em modo best-effort para recuperar nomes de clubes por teamId.
 */
async function fetchEaFiltersTeamMap({
  endpoint = DEFAULT_EA_ENDPOINT,
  locale = DEFAULT_LOCALE,
  delayMs = DEFAULT_DELAY_MS,
  retries = 1,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== "function") return new Map();
  try {
    const cleanEndpoint = String(endpoint || DEFAULT_EA_ENDPOINT).replace(/\/+$/, "");
    const filtersBase = cleanEndpoint.endsWith("/filters")
      ? cleanEndpoint
      : `${cleanEndpoint}/filters`;
    const sep = filtersBase.includes("?") ? "&" : "?";
    const url = `${filtersBase}${sep}locale=${encodeURIComponent(locale)}`;
    const payload = await fetchJsonWithRetries(url, { fetchImpl, retries, delayMs });
    return extractTeamsFromFiltersPayload(payload);
  } catch {
    return new Map();
  }
}

/**
 * Combina o mapa do /filters com qualquer par (teamId -> nome) presente nos próprios itens.
 */
function buildTeamNameMap(items, filtersTeamMap = new Map()) {
  const map = new Map(filtersTeamMap instanceof Map ? filtersTeamMap : []);
  if (!Array.isArray(items)) return map;
  for (const item of items) {
    const id = extractTeamId(item);
    const label = extractDirectTeamName(item);
    if (id && label && !map.has(id)) {
      map.set(id, label);
    }
  }
  return map;
}

/**
 * Converte um objeto de jogador da API da EA para uma linha na ordem de CANONICAL_HEADERS.
 */
function mapEaPlayerToCsvRow(item, index = 0, options = {}) {
  const stats = item?.stats || item?.attributes || {};
  const name =
    item?.commonName ||
    [item?.firstName, item?.lastName].filter(Boolean).join(" ").trim() ||
    item?.name ||
    "";
  const ovr = item?.overallRating ?? item?.ovr ?? "";
  const rank = item?.rank ?? index + 1;
  const pos = String(
    item?.position?.shortLabel || item?.position?.id || item?.position || "",
  ).toUpperCase();
  const altPositions = Array.isArray(item?.alternatePositions)
    ? item.alternatePositions
        .map((p) => (typeof p === "string" ? p : p?.shortLabel || p?.id || ""))
        .filter(Boolean)
        .join(", ")
    : String(item?.alternatePositions || "");

  const isGK = pos === "GK";

  const gkDiving = readStat(stats, "gkDiving", "goalkeepingDiving", "diving", "gk_div");
  const gkHandling = readStat(stats, "gkHandling", "goalkeepingHandling", "handling", "gk_han");
  const gkKicking = readStat(stats, "gkKicking", "goalkeepingKicking", "kicking", "gk_kic");
  const gkPositioning = readStat(stats, "gkPositioning", "goalkeepingPositioning", "gk_pos");
  const gkReflexes = readStat(stats, "gkReflexes", "goalkeepingReflexes", "reflexes", "gk_ref");

  const sprintSpeed = readStat(stats, "sprintSpeed", "movementSprintSpeed");
  const gkSpeed = readStat(stats, "gkSpeed", "goalkeepingSpeed", "sprintSpeed");

  let pac = readStat(stats, "pac", "pace");
  let sho = readStat(stats, "sho", "shooting");
  let pas = readStat(stats, "pas", "passing");
  let dri = readStat(stats, "dri", "dribbling");
  let def = readStat(stats, "def", "defending");
  let phy = readStat(stats, "phy", "physic", "physicality");

  if (isGK) {
    if (pac === "") pac = gkDiving;
    if (sho === "") sho = gkHandling;
    if (pas === "") pas = gkKicking;
    if (dri === "") dri = gkReflexes;
    if (def === "") def = gkSpeed !== "" ? gkSpeed : sprintSpeed;
    if (phy === "") phy = gkPositioning;
  }

  const age =
    Number.isFinite(Number(item?.age)) && Number(item?.age) > 0
      ? Number(item.age)
      : computeAgeFromBirthdate(item?.birthdate || item?.birthDate);

  const nation = item?.nationality?.label || item?.nationality?.name || item?.nation || "";
  const league =
    item?.leagueName ||
    item?.league?.label ||
    item?.league?.name ||
    item?.team?.leagueName ||
    item?.team?.league?.label ||
    "";
  const teamId = extractTeamId(item);
  const team =
    extractDirectTeamName(item) ||
    (teamId && options?.teamNameById?.get(teamId)) ||
    "";
  const url =
    item?.url ||
    (item?.id
      ? `https://www.ea.com/games/ea-sports-fc/ratings/player-ratings/${slugifyPlayerName(name) || "player"}/${item.id}`
      : "");

  return buildRowFromMap(index, {
    Rank: rank,
    Name: name,
    OVR: ovr,
    PAC: pac,
    SHO: sho,
    PAS: pas,
    DRI: dri,
    DEF: def,
    PHY: phy,
    Acceleration: readStat(stats, "acceleration", "movementAcceleration"),
    "Sprint Speed": sprintSpeed,
    Positioning: readStat(stats, "positioning", "attackPositioning", "attPosition", "mentalityPositioning"),
    Finishing: readStat(stats, "finishing", "attackingFinishing"),
    "Shot Power": readStat(stats, "shotPower", "powerShotPower"),
    "Long Shots": readStat(stats, "longShots", "powerLongShots"),
    Volleys: readStat(stats, "volleys", "attackingVolleys"),
    Penalties: readStat(stats, "penalties", "mentalityPenalties"),
    Vision: readStat(stats, "vision", "mentalityVision"),
    Crossing: readStat(stats, "crossing", "attackingCrossing"),
    "Free Kick Accuracy": readStat(stats, "freeKickAccuracy", "fkAccuracy", "skillFkAccuracy", "fkAcc"),
    "Short Passing": readStat(stats, "shortPassing", "attackingShortPassing"),
    "Long Passing": readStat(stats, "longPassing", "skillLongPassing"),
    Curve: readStat(stats, "curve", "skillCurve"),
    Dribbling: readStat(stats, "dribblingDetail", "skillDribbling", "dribbling", "dri"),
    Agility: readStat(stats, "agility", "movementAgility"),
    Balance: readStat(stats, "balance", "movementBalance"),
    Reactions: readStat(stats, "reactions", "movementReactions"),
    "Ball Control": readStat(stats, "ballControl", "skillBallControl"),
    Composure: readStat(stats, "composure", "mentalityComposure"),
    Interceptions: readStat(stats, "interceptions", "mentalityInterceptions"),
    "Heading Accuracy": readStat(stats, "headingAccuracy", "attackingHeadingAccuracy", "headingAcc"),
    "Def Awareness": readStat(stats, "defensiveAwareness", "defAwareness", "defendingMarkingAwareness", "marking"),
    "Standing Tackle": readStat(stats, "standingTackle", "defendingStandingTackle", "standTackle"),
    "Sliding Tackle": readStat(stats, "slidingTackle", "defendingSlidingTackle", "slideTackle"),
    Jumping: readStat(stats, "jumping", "powerJumping"),
    Stamina: readStat(stats, "stamina", "powerStamina"),
    Strength: readStat(stats, "strength", "powerStrength"),
    Aggression: readStat(stats, "aggression", "mentalityAggression"),
    Position: pos,
    "Weak foot": item?.weakFootAbility ?? item?.weakFoot ?? "",
    "Skill moves": item?.skillMoves ?? "",
    "Preferred foot": formatPreferredFoot(item?.preferredFoot),
    Height: formatHeight(item?.height),
    Weight: formatWeight(item?.weight),
    "Alternative positions": altPositions,
    Age: age,
    Nation: nation,
    League: league,
    Team: team,
    "play style": extractPlayStyles(item),
    url,
    "GK Diving": isGK ? gkDiving : "",
    "GK Handling": isGK ? gkHandling : "",
    "GK Kicking": isGK ? gkKicking : "",
    "GK Positioning": isGK ? gkPositioning : "",
    "GK Reflexes": isGK ? gkReflexes : "",
    Gender: resolveGender(item),
  });
}

function isTlsCertificateError(err) {
  const code = err?.code || err?.cause?.code || "";
  const msg = String(err?.message || err?.cause?.message || "");
  return (
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    code === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    code === "DEPTH_ZERO_SELF_SIGNED_CERT" ||
    /self[- ]signed certificate|unable to verify the first certificate/i.test(msg)
  );
}

async function fetchJsonWithRetries(url, { fetchImpl, retries = DEFAULT_RETRIES, delayMs = DEFAULT_DELAY_MS }) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "CornerTacticalManager/1.0 (+https://www.ea.com/games/ea-sports-fc/ratings)",
        },
      });

      if (res.ok) {
        return await res.json();
      }

      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === retries) {
        throw new Error(`HTTP ${res.status} ao consultar ${url}`);
      }
      const backoff = Math.max(delayMs, 250) * Math.pow(2, attempt);
      await sleep(backoff);
    } catch (err) {
      lastErr = err;
      if (isTlsCertificateError(err)) {
        const tlsErr = new Error(
          `Falha de certificado TLS ao acessar ${url} (${err?.cause?.code || err.code || "certificado não confiável"}). ` +
            "Possível proxy/firewall corporativo interceptando HTTPS. Tente: " +
            "(1) executar `node --use-system-ca build_tools/update_all.js`, " +
            "(2) definir `NODE_EXTRA_CA_CERTS=<caminho-do-certificado.pem>`, " +
            "(3) rodar em rede sem proxy TLS, ou " +
            "(4) importar um CSV local com `--source=csv --input=./eafc26.csv`.",
        );
        tlsErr.cause = err;
        throw tlsErr;
      }
      if (attempt === retries) throw err;
      const backoff = Math.max(delayMs, 250) * Math.pow(2, attempt);
      await sleep(backoff);
    }
  }
  throw lastErr;
}

/**
 * Pagina a API de ratings da EA, deduplica e ordena por OVR decrescente.
 */
async function fetchAllEaPlayers({
  endpoint = DEFAULT_EA_ENDPOINT,
  locale = DEFAULT_LOCALE,
  limit = DEFAULT_LIMIT,
  delayMs = DEFAULT_DELAY_MS,
  retries = DEFAULT_RETRIES,
  maxPages = Infinity,
  fetchImpl = globalThis.fetch,
  onProgress = null,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("fetch indisponível neste ambiente Node.js.");
  }

  const pageSize = Math.max(1, parseInt(limit, 10) || DEFAULT_LIMIT);
  const items = [];
  const seenKeys = new Set();
  let offset = 0;
  let page = 0;
  let totalItems = null;

  while (page < maxPages) {
    const sep = endpoint.includes("?") ? "&" : "?";
    const url = `${endpoint}${sep}locale=${encodeURIComponent(locale)}&limit=${pageSize}&offset=${offset}`;
    const payload = await fetchJsonWithRetries(url, { fetchImpl, retries, delayMs });

    const batch = Array.isArray(payload?.items)
      ? payload.items
      : Array.isArray(payload)
        ? payload
        : [];

    if (totalItems === null) {
      const candidateTotal = payload?.totalItems ?? payload?.total ?? payload?.count;
      if (Number.isFinite(Number(candidateTotal)) && Number(candidateTotal) > 0) {
        totalItems = Number(candidateTotal);
      }
    }

    if (batch.length === 0) break;

    for (const item of batch) {
      const fallbackName =
        item?.commonName ||
        [item?.firstName, item?.lastName].filter(Boolean).join(" ").trim() ||
        item?.name ||
        "";
      const teamName = extractDirectTeamName(item);
      const key =
        item?.id !== undefined && item?.id !== null && item?.id !== ""
          ? `id:${item.id}`
          : `fallback:${fallbackName.toLowerCase()}|${teamName.toLowerCase()}|${item?.overallRating ?? ""}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        items.push(item);
      }
    }

    page++;
    if (typeof onProgress === "function") {
      onProgress({ page, fetched: items.length, totalItems, offset });
    }

    offset += batch.length;
    if (batch.length < pageSize) break;
    if (totalItems !== null && offset >= totalItems) break;
    if (page < maxPages && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  items.sort((a, b) => (Number(b?.overallRating ?? b?.ovr) || 0) - (Number(a?.overallRating ?? a?.ovr) || 0));
  return items;
}

/**
 * Converte qualquer CSV externo (EA FC / SoFIFA / Kaggle, com ',', ';' ou '\t')
 * para linhas no formato exato de CANONICAL_HEADERS.
 */
function normalizeExternalCsvText(rawCsvText) {
  const clean = String(rawCsvText || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
  const lines = clean.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error("O arquivo CSV externo está vazio ou sem linhas de dados.");
  }

  const first = lines[0];
  const sep = first.includes(";") ? ";" : first.includes("\t") ? "\t" : ",";
  const headers = parseCSVLine(first, sep);
  const cols = buildColumnIndex(headers);

  if (cols.idxName === -1 || cols.idxClub === -1) {
    throw new Error(
      `Colunas obrigatórias de Nome/Clube não encontradas no CSV. Cabeçalhos detectados: ${headers.slice(0, 15).join(", ")}`,
    );
  }

  const get = (row, idx) => (idx !== -1 && row[idx] !== undefined ? String(row[idx]).trim() : "");
  const getColExact = (...names) => {
    for (const n of names) {
      const k = n.toLowerCase();
      if (cols.raw[k] !== undefined) return cols.raw[k];
    }
    return -1;
  };

  const idxRank = getColExact("rank");
  const idxSkillMoves = getColExact("skill moves", "skill_moves");
  const idxHeight = getColExact("height", "height_cm");
  const idxWeight = getColExact("weight", "weight_kg");
  const idxUrl = getColExact("url", "player_url", "sofifa_url");

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const raw = parseCSVLine(lines[i], sep);
    const name = get(raw, cols.idxName);
    if (!name) continue;

    const rawPrimaryPos = get(raw, cols.idxPos);
    const tokens = rawPrimaryPos
      .replace(/"/g, "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const mainPos = tokens[0] || "";
    const altFromPrimary = tokens.slice(1);
    const rawAlt = get(raw, cols.idxAltPos);
    const altList = [...altFromPrimary];
    if (rawAlt) {
      rawAlt
        .replace(/"/g, "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((p) => {
          if (p !== mainPos && !altList.includes(p)) altList.push(p);
        });
    }

    const isGK = mainPos.toUpperCase() === "GK";
    const gkDiv = get(raw, cols.idxDiv);
    const gkHan = get(raw, cols.idxHan);
    const gkKic = get(raw, cols.idxKic);
    const gkPos = get(raw, cols.idxPosGk);
    const gkRef = get(raw, cols.idxRef);
    const gkSpd = get(raw, cols.idxSpd);
    const spr = get(raw, cols.idxSpr);

    let pac = get(raw, cols.idxPac);
    let sho = get(raw, cols.idxSho);
    let pas = get(raw, cols.idxPas);
    let dri = get(raw, cols.idxDri);
    let def = get(raw, cols.idxDef);
    let phy = get(raw, cols.idxPhy);

    if (isGK) {
      if (!pac) pac = gkDiv;
      if (!sho) sho = gkHan;
      if (!pas) pas = gkKic;
      if (!dri) dri = gkRef;
      if (!def) def = gkSpd || spr;
      if (!phy) phy = gkPos;
    }

    const rowIdx = rows.length;
    const rawGender = get(raw, cols.idxGender).toLowerCase();
    const gender =
      rawGender === "f" || rawGender === "female" || rawGender === "fem" || rawGender === "women"
        ? "F"
        : rawGender === "m" || rawGender === "male" || rawGender === "masc" || rawGender === "men"
          ? "M"
          : "";

    rows.push(
      buildRowFromMap(rowIdx, {
        Rank: get(raw, idxRank) || rowIdx + 1,
        Name: name,
        OVR: get(raw, cols.idxOvr),
        PAC: pac,
        SHO: sho,
        PAS: pas,
        DRI: dri,
        DEF: def,
        PHY: phy,
        Acceleration: get(raw, cols.idxAcc),
        "Sprint Speed": spr,
        Positioning: get(raw, cols.idxPosit),
        Finishing: get(raw, cols.idxFinish),
        "Shot Power": get(raw, cols.idxShotP),
        "Long Shots": get(raw, cols.idxLongS),
        Volleys: get(raw, cols.idxVolleys),
        Penalties: get(raw, cols.idxPenalties),
        Vision: get(raw, cols.idxVision),
        Crossing: get(raw, cols.idxCrossing),
        "Free Kick Accuracy": get(raw, cols.idxFKAcc),
        "Short Passing": get(raw, cols.idxShortP),
        "Long Passing": get(raw, cols.idxLongP),
        Curve: get(raw, cols.idxCurve),
        Dribbling: get(raw, cols.idxDribblingDet) || dri,
        Agility: get(raw, cols.idxAgi),
        Balance: get(raw, cols.idxBal),
        Reactions: get(raw, cols.idxRea),
        "Ball Control": get(raw, cols.idxBallC),
        Composure: get(raw, cols.idxComp),
        Interceptions: get(raw, cols.idxInt),
        "Heading Accuracy": get(raw, cols.idxHead),
        "Def Awareness": get(raw, cols.idxDefAw),
        "Standing Tackle": get(raw, cols.idxStandT),
        "Sliding Tackle": get(raw, cols.idxSlideT),
        Jumping: get(raw, cols.idxJump),
        Stamina: get(raw, cols.idxSta),
        Strength: get(raw, cols.idxStr),
        Aggression: get(raw, cols.idxAgg),
        Position: mainPos,
        "Weak foot": get(raw, cols.idxWeakFoot),
        "Skill moves": get(raw, idxSkillMoves),
        "Preferred foot": formatPreferredFoot(get(raw, cols.idxFoot)),
        Height: formatHeight(get(raw, idxHeight)),
        Weight: formatWeight(get(raw, idxWeight)),
        "Alternative positions": altList.join(", "),
        Age: get(raw, cols.idxAge),
        Nation: get(raw, cols.idxNat),
        League: get(raw, cols.idxLeague),
        Team: get(raw, cols.idxClub),
        "play style": get(raw, cols.idxPlayStyle),
        url: get(raw, idxUrl),
        "GK Diving": isGK ? gkDiv : "",
        "GK Handling": isGK ? gkHan : "",
        "GK Kicking": isGK ? gkKickingFallback(gkKic, pas) : "",
        "GK Positioning": isGK ? gkPos : "",
        "GK Reflexes": isGK ? gkRef : "",
        Gender: gender,
      }),
    );
  }

  return rows;
}

function gkKickingFallback(gkKic, pas) {
  return gkKic || pas || "";
}

function serializeCanonicalCsv(rows) {
  const headerLine = CANONICAL_HEADERS.map(escapeCsvValue).join(",");
  const dataLines = rows.map((row) => row.map(escapeCsvValue).join(","));
  return `${[headerLine, ...dataLines].join("\n")}\n`;
}

/**
 * Grava rows no formato canônico com validação mínima, backup .bak e escrita atômica.
 */
function writeCanonicalCsv({
  rows,
  outPath = path.join(__dirname, "../all_players.csv"),
  backup = true,
  dryRun = false,
  minPlayers = 1000,
}) {
  if (!Array.isArray(rows) || rows.length < minPlayers) {
    throw new Error(
      `Quantidade insuficiente de jogadores (${Array.isArray(rows) ? rows.length : 0} < mínimo ${minPlayers}). Arquivo não foi sobrescrito.`,
    );
  }

  const csvContent = serializeCanonicalCsv(rows);
  const backupPath = `${outPath}.bak`;

  if (dryRun) {
    return {
      written: false,
      dryRun: true,
      count: rows.length,
      outPath,
      backupCreated: false,
    };
  }

  const dir = path.dirname(outPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  let backupCreated = false;
  if (backup && fs.existsSync(outPath)) {
    fs.copyFileSync(outPath, backupPath);
    backupCreated = true;
  }

  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, csvContent, "utf8");
  fs.renameSync(tmpPath, outPath);

  return {
    written: true,
    dryRun: false,
    count: rows.length,
    outPath,
    backupCreated,
    backupPath: backupCreated ? backupPath : null,
  };
}

function parseCliArgs(argv) {
  const opts = { positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        opts[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
          opts[key] = next;
          i++;
        } else {
          opts[key] = true;
        }
      }
    } else {
      opts.positional.push(arg);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Uso: node build_tools/fetch_ea_ratings.js [opções]

Opções:
  --source=ea|csv        Fonte dos dados (padrão: ea)
  --input=<path|url>     Caminho local ou URL HTTP de CSV externo (usado com --source=csv)
  --endpoint=<url>       Endpoint da EA Ratings API (padrão: ${DEFAULT_EA_ENDPOINT})
  --locale=<loc>         Idioma da API EA (padrão: ${DEFAULT_LOCALE})
  --limit=<n>            Itens por página na API EA (padrão: ${DEFAULT_LIMIT})
  --delay=<ms>           Intervalo entre páginas em ms (padrão: ${DEFAULT_DELAY_MS})
  --retries=<n>          Tentativas em caso de HTTP 429/5xx (padrão: ${DEFAULT_RETRIES})
  --max-pages=<n>        Limite máximo de páginas para testes
  --out=<path>           CSV de saída (padrão: ./all_players.csv)
  --min-players=<n>      Mínimo de jogadores para gravar (padrão: 1000)
  --no-backup            Não cria arquivo .bak antes de sobrescrever
  --dry-run              Executa sem gravar arquivos em disco
  --help                 Exibe esta ajuda`);
}

async function runFetchCli(opts) {
  const source = String(opts.source || "ea").toLowerCase();
  if (!["ea", "csv"].includes(source)) {
    throw new Error(`Fonte inválida "${source}". Use --source=ea ou --source=csv.`);
  }

  const outPath = opts.out ? path.resolve(opts.out) : path.join(__dirname, "../all_players.csv");
  const minPlayers = opts["min-players"] !== undefined ? parseInt(opts["min-players"], 10) : 1000;
  const backup = !Boolean(opts["no-backup"]);
  const dryRun = Boolean(opts["dry-run"]);

  let rows;
  if (source === "csv") {
    const input = opts.input || opts.positional[0];
    if (!input) {
      throw new Error("Para --source=csv, informe --input=<caminho-ou-url>.");
    }
    let rawText;
    if (/^https?:\/\//i.test(input)) {
      const res = await fetch(input);
      if (!res.ok) throw new Error(`HTTP ${res.status} ao baixar CSV de ${input}`);
      rawText = await res.text();
    } else {
      const resolved = path.resolve(input);
      if (!fs.existsSync(resolved)) throw new Error(`CSV de entrada não encontrado: ${resolved}`);
      rawText = fs.readFileSync(resolved, "utf8");
    }
    rows = normalizeExternalCsvText(rawText);
  } else {
    const endpoint = opts.endpoint || DEFAULT_EA_ENDPOINT;
    const locale = opts.locale || DEFAULT_LOCALE;
    const delayMs = opts.delay !== undefined ? parseInt(opts.delay, 10) : DEFAULT_DELAY_MS;
    const retries = opts.retries !== undefined ? parseInt(opts.retries, 10) : DEFAULT_RETRIES;

    const filtersTeamMap = await fetchEaFiltersTeamMap({
      endpoint,
      locale,
      delayMs,
      retries: 1,
    });
    const players = await fetchAllEaPlayers({
      endpoint,
      locale,
      limit: opts.limit !== undefined ? parseInt(opts.limit, 10) : DEFAULT_LIMIT,
      delayMs,
      retries,
      maxPages: opts["max-pages"] !== undefined ? parseInt(opts["max-pages"], 10) : Infinity,
      onProgress: ({ page, fetched, totalItems }) => {
        const totalLabel = totalItems ? `/${totalItems}` : "";
        console.log(`  Página ${page}: ${fetched}${totalLabel} jogadores coletados...`);
      },
    });
    const teamNameById = buildTeamNameMap(players, filtersTeamMap);
    const idxTeam = CANONICAL_HEADERS.indexOf("Team");
    const emptySamples = [];
    let emptyTeamCount = 0;
    rows = players.map((p, idx) => {
      const row = mapEaPlayerToCsvRow(p, idx, { teamNameById });
      if (!row[idxTeam]) {
        emptyTeamCount++;
        if (emptySamples.length < 3) {
          emptySamples.push({
            id: p?.id,
            name: row[CANONICAL_HEADERS.indexOf("Name")],
            league: row[CANONICAL_HEADERS.indexOf("League")],
            rawTeam: p?.team ?? null,
          });
        }
      }
      return row;
    });
    if (emptyTeamCount > 0) {
      console.warn(
        `⚠️ ${emptyTeamCount} jogadores permaneceram sem Team (amostra rawTeam): ${JSON.stringify(emptySamples)}`,
      );
    }
  }

  return writeCanonicalCsv({
    rows,
    outPath,
    backup,
    dryRun,
    minPlayers: Number.isFinite(minPlayers) ? minPlayers : 1000,
  });
}

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }
  console.log("⏳ Coletando e padronizando base de jogadores...");
  runFetchCli(opts)
    .then((res) => {
      console.log(
        `✅ ${res.count} jogadores processados para ${res.outPath}${res.dryRun ? " [DRY-RUN]" : ""}`,
      );
    })
    .catch((err) => {
      console.error("❌ Erro:", err.message);
      process.exit(1);
    });
}

module.exports = {
  CANONICAL_HEADERS,
  DEFAULT_EA_ENDPOINT,
  escapeCsvValue,
  readStat,
  computeAgeFromBirthdate,
  formatHeight,
  formatWeight,
  mapEaPlayerToCsvRow,
  extractTeamsFromFiltersPayload,
  fetchEaFiltersTeamMap,
  buildTeamNameMap,
  fetchAllEaPlayers,
  normalizeExternalCsvText,
  serializeCanonicalCsv,
  writeCanonicalCsv,
  parseCliArgs,
  runFetchCli,
};
