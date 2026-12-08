const PositionEnrichment = require("./position_enrichment.js");
const { normalizeString } = require("./gerador.js");
const {
  CANONICAL_HEADERS,
  formatHeight,
  formatWeight,
} = require("./fetch_ea_ratings.js");
const {
  ESPN_SITE_BASE,
  normalizePlayerName,
} = require("./backfill_espn_teams.js");

const CONMEBOL_NATION_TO_LEAGUE = {
  argentina: "LPF",
  brazil: "Brasileirão Série A",
  brasil: "Brasileirão Série A",
  chile: "Liga Chile",
  colombia: "Liga Colombia",
  uruguay: "Liga Uruguay",
  peru: "Liga Peru",
  ecuador: "Liga Ecuador",
  paraguay: "Liga Paraguay",
  bolivia: "Liga Bolivia",
  venezuela: "Liga Venezuela",
};

// Chaves normalizadas (sem acento, minúsculas) -> liga nacional
const CONMEBOL_CLUB_LEAGUES = {
  // Chile
  "colo colo": "Liga Chile",
  "colo-colo": "Liga Chile",
  "u. de chile": "Liga Chile",
  "universidad de chile": "Liga Chile",
  "uni. catolica": "Liga Chile",
  "universidad catolica": "Liga Chile",
  palestino: "Liga Chile",
  "deportes iquique": "Liga Chile",
  "union espanola": "Liga Chile",
  "audax italiano": "Liga Chile",
  "everton de vina": "Liga Chile",
  "huachipato": "Liga Chile",
  "cobresal": "Liga Chile",
  "coquimbo unido": "Liga Chile",
  "o'higgins": "Liga Chile",
  // Colômbia
  "atl. nacional": "Liga Colombia",
  "atletico nacional": "Liga Colombia",
  "america de cali": "Liga Colombia",
  bucaramanga: "Liga Colombia",
  "once caldas": "Liga Colombia",
  millonarios: "Liga Colombia",
  junior: "Liga Colombia",
  "independiente santa fe": "Liga Colombia",
  "santa fe": "Liga Colombia",
  "deportivo cali": "Liga Colombia",
  "ind. medellin": "Liga Colombia",
  "deportes tolima": "Liga Colombia",
  // Uruguai
  nacional: "Liga Uruguay",
  penarol: "Liga Uruguay",
  "boston river": "Liga Uruguay",
  "cerro largo": "Liga Uruguay",
  "racing de montevideo": "Liga Uruguay",
  "racing club": "Liga Uruguay",
  "defensor sporting": "Liga Uruguay",
  danubio: "Liga Uruguay",
  "liverpool fc": "Liga Uruguay",
  "wanderers": "Liga Uruguay",
  // Peru
  "alianza lima": "Liga Peru",
  "sporting cristal": "Liga Peru",
  universitario: "Liga Peru",
  "fbc melgar": "Liga Peru",
  cienciano: "Liga Peru",
  "atletico grau": "Liga Peru",
  "sport boys": "Liga Peru",
  "cusco fc": "Liga Peru",
  // Equador
  "barcelona sc": "Liga Ecuador",
  idv: "Liga Ecuador",
  "independiente del valle": "Liga Ecuador",
  "ldu quito": "Liga Ecuador",
  "mushuc runa": "Liga Ecuador",
  "u. catolica": "Liga Ecuador",
  emelec: "Liga Ecuador",
  "el nacional": "Liga Ecuador",
  "aucas": "Liga Ecuador",
  // Paraguai
  "cerro porteno": "Liga Paraguay",
  libertad: "Liga Paraguay",
  olimpia: "Liga Paraguay",
  guarani: "Liga Paraguay",
  "sportivo luqueno": "Liga Paraguay",
  "nacional asuncion": "Liga Paraguay",
  // Bolívia
  bolivar: "Liga Bolivia",
  "san antonio": "Liga Bolivia",
  "gv san jose": "Liga Bolivia",
  "nacional potosi": "Liga Bolivia",
  "the strongest": "Liga Bolivia",
  "always ready": "Liga Bolivia",
  "jorge wilstermann": "Liga Bolivia",
  // Venezuela
  "carabobo fc": "Liga Venezuela",
  "caracas fc": "Liga Venezuela",
  "dep. tachira": "Liga Venezuela",
  "puerto cabello": "Liga Venezuela",
  "monagas sc": "Liga Venezuela",
  "deportivo la guaira": "Liga Venezuela",
};

const BRASILEIRAO_CLUB_BASE_OVR = {
  flamengo: 77,
  palmeiras: 77,
  botafogo: 76,
  "atletico-mg": 75,
  "atletico mg": 75,
  "sao paulo": 75,
  internacional: 75,
  cruzeiro: 75,
  corinthians: 75,
  bahia: 74,
  fluminense: 74,
  gremio: 74,
  "red bull bragantino": 73,
  santos: 73,
  "vasco da gama": 73,
  "athletico-pr": 73,
  "athletico pr": 73,
  vitoria: 71,
  mirassol: 71,
  coritiba: 70,
  chapecoense: 69,
  remo: 68,
};

const BRASILEIRAO_SERIE_B_CLUB_BASE_OVR = {
  fortaleza: 71,
  ceara: 70,
  sport: 69,
  "sport recife": 69,
  juventude: 69,
  criciuma: 69,
  goias: 68,
  cuiaba: 68,
  "america mineiro": 68,
  "america-mg": 68,
  "atletico goianiense": 68,
  "atletico-go": 68,
  avai: 67,
  crb: 67,
  novorizontino: 67,
  "vila nova": 67,
  "ponte preta": 66,
  "operario pr": 66,
  "operario-pr": 66,
  nautico: 65,
  londrina: 65,
  "botafogo-sp": 65,
  "botafogo sp": 65,
  athletic: 64,
  "athletic club": 64,
  "sao bernardo": 64,
};

const API_NATIVE_LEAGUES = [
  {
    leagueName: "Brasileirão Série A",
    espnSlug: "bra.1",
    defaultBaseOvr: 72,
    minOvr: 60,
    maxOvr: 84,
    clubBaseOvr: BRASILEIRAO_CLUB_BASE_OVR,
  },
  {
    leagueName: "Brasileirão Série B",
    espnSlug: "bra.2",
    defaultBaseOvr: 66,
    minOvr: 55,
    maxOvr: 74,
    clubBaseOvr: BRASILEIRAO_SERIE_B_CLUB_BASE_OVR,
  },
];

const SOURCE_CONMEBOL_LEAGUES = new Set([
  "libertadores",
  "sudamericana",
  "liga chile",
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function clampStat(val, min = 35, max = 92) {
  return Math.max(min, Math.min(max, Math.round(Number(val) || 65)));
}

/**
 * Organiza ligas sul-americanas em `rows` in-place:
 * - Mescla Deportivo Riestra -> Dep. Riestra na LPF
 * - Desambigua Racing Club (Sudamericana/Libertadores -> Racing de Montevideo)
 * - Reclassifica clubes de Libertadores/Sudamericana/Liga Chile para suas ligas nacionais
 */
function organizeSouthAmericanLeagues(rows, headers = CANONICAL_HEADERS) {
  const idxTeam = headers.indexOf("Team");
  const idxLeague = headers.indexOf("League");
  const idxNation = headers.indexOf("Nation");

  if (!Array.isArray(rows) || idxTeam === -1 || idxLeague === -1) {
    return {
      clubsReclassified: 0,
      playersUpdated: 0,
      byLeague: {},
      riestraMerged: 0,
      racingDisambiguated: 0,
    };
  }

  let riestraMerged = 0;
  let racingDisambiguated = 0;

  // Passo 1: normalizar nomes conflitantes antes de agrupar
  for (const row of rows) {
    const team = String(row[idxTeam] || "").trim();
    const leagueNorm = normalizeString(row[idxLeague]);
    const teamNorm = normalizeString(team);

    if (leagueNorm === "lpf" && teamNorm === "deportivo riestra") {
      row[idxTeam] = "Dep. Riestra";
      riestraMerged++;
    } else if (
      (leagueNorm === "sudamericana" || leagueNorm === "libertadores") &&
      teamNorm === "racing club"
    ) {
      row[idxTeam] = "Racing de Montevideo";
      racingDisambiguated++;
    }
  }

  // Passo 2: agrupar linhas dos clubes de Libertadores / Sudamericana / Liga Chile
  const clubsMap = new Map();
  for (const row of rows) {
    const team = String(row[idxTeam] || "").trim();
    const league = String(row[idxLeague] || "").trim();
    const leagueNorm = normalizeString(league);
    if (!team || !SOURCE_CONMEBOL_LEAGUES.has(leagueNorm)) continue;

    const key = `${leagueNorm}::${normalizeString(team)}`;
    if (!clubsMap.has(key)) {
      clubsMap.set(key, { team, league, rows: [], nations: new Map() });
    }
    const bucket = clubsMap.get(key);
    bucket.rows.push(row);
    if (idxNation !== -1) {
      const natNorm = normalizeString(row[idxNation]);
      if (natNorm) {
        bucket.nations.set(natNorm, (bucket.nations.get(natNorm) || 0) + 1);
      }
    }
  }

  let clubsReclassified = 0;
  let playersUpdated = 0;
  const byLeague = {};

  for (const bucket of clubsMap.values()) {
    const teamNorm = normalizeString(bucket.team);
    let targetLeague = CONMEBOL_CLUB_LEAGUES[teamNorm] || "";

    if (!targetLeague && bucket.nations.size > 0) {
      let bestNation = "";
      let bestCount = 0;
      for (const [nat, count] of bucket.nations.entries()) {
        if (count > bestCount) {
          bestCount = count;
          bestNation = nat;
        }
      }
      const share = bestCount / bucket.rows.length;
      if (share >= 0.45 && CONMEBOL_NATION_TO_LEAGUE[bestNation]) {
        targetLeague = CONMEBOL_NATION_TO_LEAGUE[bestNation];
      }
    }

    if (!targetLeague) continue;

    let changedClub = false;
    for (const row of bucket.rows) {
      if (row[idxLeague] !== targetLeague) {
        row[idxLeague] = targetLeague;
        playersUpdated++;
        changedClub = true;
      }
    }
    if (changedClub) clubsReclassified++;
    byLeague[targetLeague] = (byLeague[targetLeague] || 0) + 1;
  }

  return {
    clubsReclassified,
    playersUpdated,
    byLeague,
    riestraMerged,
    racingDisambiguated,
  };
}

function getEspnStat(athlete, categoryName, statName) {
  const categories = athlete?.statistics?.splits?.categories;
  if (!Array.isArray(categories)) return 0;
  const cat = categories.find((c) => c?.name === categoryName);
  const stat = cat?.stats?.find((s) => s?.name === statName);
  const val = Number(stat?.value);
  return Number.isFinite(val) ? val : 0;
}

function inferEaPositionFromEspn(athlete) {
  const fullPos = normalizeString(
    athlete?.position?.displayName || athlete?.position?.name || "",
  );
  if (fullPos.includes("goalkeeper") || fullPos.includes("keeper")) {
    return { pos: "GK", alt: "" };
  }
  if (fullPos.includes("left back") || fullPos.includes("left wing back") || fullPos.includes("left wing-back")) {
    return { pos: "LB", alt: "CB" };
  }
  if (fullPos.includes("right back") || fullPos.includes("right wing back") || fullPos.includes("right wing-back")) {
    return { pos: "RB", alt: "CB" };
  }
  if (fullPos.includes("center back") || fullPos.includes("centre back") || fullPos.includes("central defender")) {
    return { pos: "CB", alt: "" };
  }
  if (fullPos.includes("defensive midfielder")) {
    return { pos: "CDM", alt: "CM" };
  }
  if (fullPos.includes("attacking midfielder")) {
    return { pos: "CAM", alt: "CM" };
  }
  if (fullPos.includes("left winger") || fullPos.includes("left midfielder")) {
    return { pos: "LW", alt: "ST" };
  }
  if (fullPos.includes("right winger") || fullPos.includes("right midfielder")) {
    return { pos: "RW", alt: "ST" };
  }
  if (fullPos.includes("striker") || fullPos.includes("center forward") || fullPos.includes("centre forward")) {
    return { pos: "ST", alt: "LW" };
  }

  const abbr = String(
    athlete?.position?.abbreviation || athlete?.position?.name || "",
  )
    .trim()
    .toUpperCase();
  const jersey = parseInt(athlete?.jersey, 10) || 0;
  const goals = getEspnStat(athlete, "offensive", "totalGoals");
  const assists = getEspnStat(athlete, "offensive", "goalAssists");

  if (abbr === "G" || abbr === "GK") return { pos: "GK", alt: "" };
  if (abbr === "D" || abbr === "DF") {
    // Numeração tradicional no Brasil: 2 = lateral-direito, 6 = lateral-esquerdo,
    // 3 e 4 = zagueiros. Antes a 3 virava lateral-esquerdo (ex.: Léo Ortiz).
    if ([2, 12, 13, 22, 32].includes(jersey)) return { pos: "RB", alt: "CB" };
    if ([6, 16, 26, 36, 46, 66].includes(jersey)) return { pos: "LB", alt: "CB" };
    return { pos: "CB", alt: "" };
  }
  if (abbr === "M" || abbr === "MF") {
    if (jersey === 5 || jersey === 8 || jersey === 15) return { pos: "CDM", alt: "CM" };
    if (jersey === 10 || jersey === 20 || goals + assists >= 5) return { pos: "CAM", alt: "CM" };
    return { pos: "CM", alt: "CDM" };
  }
  if (abbr === "F" || abbr === "FW") {
    if (jersey === 7 || jersey === 11 || assists >= 4) {
      return jersey === 7 ? { pos: "RW", alt: "ST" } : { pos: "LW", alt: "ST" };
    }
    return { pos: "ST", alt: "LW" };
  }
  return { pos: "CM", alt: "" };
}

function estimateOvrFromEspn(baseOvr, athlete, { minOvr = 56, maxOvr = 80 } = {}) {
  const apps = getEspnStat(athlete, "general", "appearances");
  const subIns = getEspnStat(athlete, "general", "subIns");
  const starts = Math.max(0, apps - subIns);
  const goals = getEspnStat(athlete, "offensive", "totalGoals");
  const assists = getEspnStat(athlete, "offensive", "goalAssists");
  const saves = getEspnStat(athlete, "goalKeeping", "saves");
  const jersey = parseInt(athlete?.jersey, 10) || 0;
  const age = parseInt(athlete?.age, 10) || 25;

  let delta = 0;
  if (starts >= 12) delta += 2;
  else if (apps >= 20) delta += 1;
  else if (apps >= 8) delta += 0;
  else if (apps >= 1) delta -= 1;
  else delta -= 4;

  if (goals + assists >= 10) delta += 2;
  else if (goals + assists >= 5) delta += 1;
  if (saves >= 25) delta += 1;
  if (jersey >= 1 && jersey <= 11 && apps >= 1) delta += 1;

  if (age <= 19) delta -= 3;
  else if (age <= 21) delta -= 2;
  else if (age <= 23) delta -= 1;
  else if (age >= 34) delta -= 2;

  const nameStr = String(
    athlete?.fullName || athlete?.displayName || athlete?.name || "",
  );
  const nameHash = Array.from(nameStr).reduce(
    (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 997,
    0,
  );
  delta += (nameHash % 5) - 2;

  // O teto acompanha a força do clube: com teto fixo de 80 e base 77, metade do
  // elenco do Flamengo ficava com OVR 80 cravado.
  const cap = Math.max(minOvr, Math.min(maxOvr, baseOvr + 5));
  return clampStat(baseOvr + delta, minOvr, cap);
}

const ALT_POSITION_FOR = {
  GK: "",
  CB: "",
  LB: "CB",
  RB: "CB",
  CDM: "CM",
  CM: "CDM",
  CAM: "CM",
  LW: "ST",
  RW: "ST",
  ST: "LW",
};

function nameHashOf(nameStr, mod = 997) {
  return Array.from(String(nameStr || "")).reduce(
    (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % mod,
    7,
  );
}

/**
 * A ESPN não informa o pé preferido. Em vez de todos destros, sorteia de forma
 * estável (pelo nome) com proporções realistas por posição.
 */
function inferPreferredFoot(pos, fullName) {
  const roll = nameHashOf(fullName, 1000) / 1000;
  const leftShare =
    pos === "LB" || pos === "LW" ? 0.7 : pos === "CB" ? 0.3 : pos === "GK" ? 0.15 : 0.22;
  return roll < leftShare ? "Left" : "Right";
}

const DEFAULT_PLAYSTYLES_BY_POS = {
  GK: ["Cross Claimer", "Far Throw", "Deflector"],
  CB: ["Block", "Aerial Fortress", "Anticipate", "Intercept"],
  LB: ["Whipped Pass", "Relentless", "Jockey"],
  RB: ["Whipped Pass", "Relentless", "Jockey"],
  CDM: ["Intercept", "Press Proven", "Long Ball Pass", "Bruiser"],
  CM: ["Press Proven", "Long Ball Pass", "Incisive Pass", "Relentless"],
  CAM: ["Incisive Pass", "Technical", "Finesse Shot", "Inventive"],
  LW: ["Rapid", "Technical", "Trickster", "Quick Step"],
  RW: ["Rapid", "Technical", "Trickster", "Quick Step"],
  ST: ["Power Shot", "Precision Header", "Low Driven Shot", "Quick Step"],
};

/** Dois estilos de jogo coerentes com a posição (antes todos eram "Meia Versátil"). */
function inferPlayStyles(pos, fullName) {
  const pool = DEFAULT_PLAYSTYLES_BY_POS[pos] || DEFAULT_PLAYSTYLES_BY_POS.CM;
  const h = nameHashOf(fullName);
  const a = pool[h % pool.length];
  const b = pool[(h + 1 + (h % (pool.length - 1))) % pool.length];
  return a === b ? a : `${a}, ${b}`;
}

function buildSynthesizedStats(pos, ovr) {
  const isGK = pos === "GK";
  const isDef = ["CB", "RB", "LB"].includes(pos);
  const isMid = ["CDM", "CM", "CAM"].includes(pos);
  const isWing = ["RW", "LW"].includes(pos);

  if (isGK) {
    const div = clampStat(ovr);
    const han = clampStat(ovr - 1);
    const kic = clampStat(ovr - 4);
    const posGk = clampStat(ovr);
    const ref = clampStat(ovr + 1);
    return {
      pac: div,
      sho: han,
      pas: kic,
      dri: ref,
      def: 46,
      phy: posGk,
      gkDiv: div,
      gkHan: han,
      gkKic: kic,
      gkPos: posGk,
      gkRef: ref,
      acc: 45,
      spr: 46,
      posit: 15,
      fin: 14,
      shotP: kic,
      longS: 15,
      vol: 14,
      pen: 22,
      vis: 52,
      cro: 16,
      fk: 15,
      shortP: 45,
      longP: kic - 5,
      cur: 16,
      driDet: 20,
      agi: 54,
      bal: 48,
      rea: clampStat(ovr - 2),
      ballC: 28,
      comp: clampStat(ovr - 6),
      inter: 20,
      head: 16,
      defAw: 20,
      standT: 18,
      slideT: 16,
      jump: clampStat(ovr - 4),
      sta: 42,
      str: clampStat(ovr - 3),
      agg: 34,
    };
  }

  const pac = clampStat(ovr + (isWing ? 6 : pos === "RB" || pos === "LB" ? 4 : isDef ? -6 : -1));
  const sho = clampStat(ovr + (pos === "ST" ? 3 : isWing ? 0 : isDef ? -18 : -4));
  const pas = clampStat(ovr + (isMid ? 2 : isWing ? -1 : isDef ? -8 : -5));
  const dri = clampStat(ovr + (isWing || pos === "CAM" ? 3 : isDef ? -10 : -1));
  const def = clampStat(ovr + (isDef ? 3 : pos === "CDM" ? 1 : isMid ? -10 : -28));
  const phy = clampStat(ovr + (isDef || pos === "CDM" ? 3 : pos === "ST" ? 1 : -5));

  return {
    pac,
    sho,
    pas,
    dri,
    def,
    phy,
    gkDiv: "",
    gkHan: "",
    gkKic: "",
    gkPos: "",
    gkRef: "",
    acc: clampStat(pac + (isWing ? 1 : -1)),
    spr: pac,
    posit: clampStat(sho + 1),
    fin: clampStat(sho + (pos === "ST" ? 2 : -2)),
    shotP: clampStat(sho + 2),
    longS: clampStat(sho - 2),
    vol: clampStat(sho - 3),
    pen: clampStat(sho - 2),
    vis: clampStat(pas + (pos === "CAM" ? 3 : -2)),
    cro: clampStat(pas + (pos === "RB" || pos === "LB" || isWing ? 3 : -6)),
    fk: clampStat(pas - 8),
    shortP: clampStat(pas + 3),
    longP: clampStat(pas),
    cur: clampStat(pas - 3),
    driDet: dri,
    agi: clampStat(dri + (isWing ? 2 : -2)),
    bal: clampStat(dri),
    rea: clampStat(ovr),
    ballC: clampStat(dri + 2),
    comp: clampStat(ovr - 2),
    inter: clampStat(def),
    head: clampStat(pos === "CB" || pos === "ST" ? ovr : def - 2),
    defAw: clampStat(def + 1),
    standT: clampStat(def + 2),
    slideT: clampStat(def - 1),
    jump: clampStat(phy + 1),
    sta: clampStat(ovr + 2, 55, 88),
    str: clampStat(phy + (pos === "CB" ? 4 : -2)),
    agg: clampStat(phy),
  };
}

function buildCsvRowFromValues(index, record) {
  const full = {
    "": index,
    "Unnamed: 0": index,
    ...record,
  };
  return CANONICAL_HEADERS.map((h) => (full[h] !== undefined && full[h] !== null ? full[h] : ""));
}

const normalizeForDebug = (s) =>
  String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

async function fetchTextBestEffort(url, { fetchImpl }) {
  try {
    const res = await fetchImpl(url, {
      headers: {
        Accept: "text/html",
        "User-Agent": "Mozilla/5.0 (compatible; CornerTacticalManager/1.0)",
      },
    });
    if (!res?.ok || typeof res.text !== "function") return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function fetchJsonBestEffort(url, { fetchImpl, retries = 1 }) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "CornerTacticalManager/1.0 (https://github.com/LuanRocha55/corner-tactical-manager)",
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

/**
 * Coleta uma liga API-Native 100% diretamente da ESPN (zero comparativo com base EA FC).
 */
async function fetchApiNativeLeagueFromEspn(
  leagueDef,
  {
    concurrency = 5,
    retries = 1,
    maxSquadSize = 30,
    fetchImpl = globalThis.fetch,
    enrichPositions = true,
    tsdbDelayMs = null,
  } = {},
) {
  if (typeof fetchImpl !== "function") {
    throw new Error(`fetch indisponível para coletar ${leagueDef.leagueName}.`);
  }

  const teamsPayload = await fetchJsonBestEffort(
    `${ESPN_SITE_BASE}/${encodeURIComponent(leagueDef.espnSlug)}/teams?limit=100`,
    { fetchImpl, retries },
  );
  const rawTeams = teamsPayload?.sports?.[0]?.leagues?.[0]?.teams || [];
  if (!Array.isArray(rawTeams) || rawTeams.length === 0) {
    return {
      leagueName: leagueDef.leagueName,
      rows: [],
      teamsFetched: 0,
      playersGenerated: 0,
      matchedFromCsv: 0,
    };
  }

  const teamsList = rawTeams
    .map((entry) => entry?.team || entry)
    .filter((t) => t && t.id);

  let idxCursor = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, teamsList.length) },
    async () => {
      const batchOut = [];
      while (idxCursor < teamsList.length) {
        const team = teamsList[idxCursor++];
        const teamName = String(team.displayName || team.name || "").trim();
        if (!teamName) continue;

        const rosterPayload = await fetchJsonBestEffort(
          `${ESPN_SITE_BASE}/${encodeURIComponent(leagueDef.espnSlug)}/teams/${encodeURIComponent(team.id)}/roster`,
          { fetchImpl, retries },
        );
        const rawAthletes = rosterPayload?.athletes;
        if (!Array.isArray(rawAthletes) || rawAthletes.length === 0) continue;

        const athletes = [];
        for (const a of rawAthletes) {
          if (Array.isArray(a?.items)) athletes.push(...a.items);
          else if (a) athletes.push(a);
        }

        const baseOvr =
          leagueDef.clubBaseOvr?.[normalizeString(teamName)] ||
          leagueDef.defaultBaseOvr ||
          70;
        const gks = [];
        const outfield = [];
        const seenNames = new Set();

        for (const athlete of athletes) {
          const fullName = String(
            athlete?.fullName || athlete?.displayName || athlete?.name || "",
          ).trim();
          if (!fullName) continue;
          const dedupeKey = normalizePlayerName(fullName);
          if (seenNames.has(dedupeKey)) continue;
          seenNames.add(dedupeKey);

          const apps = getEspnStat(athlete, "general", "appearances");
          const nation = String(athlete?.citizenship || "Brazil").trim() || "Brazil";
          const posInfo = inferEaPositionFromEspn(athlete);

          const score =
            apps * 10 + (parseInt(athlete?.age, 10) >= 19 ? 5 : 0);

          const entry = {
            athlete,
            fullName,
            nation,
            posInfo,
            score,
            isGK: posInfo.pos === "GK",
          };
          if (entry.isGK) gks.push(entry);
          else outfield.push(entry);
        }

        gks.sort((a, b) => b.score - a.score);
        outfield.sort((a, b) => b.score - a.score);
        const selectedGks = gks.slice(0, 3);
        const selectedOutfield = outfield.slice(0, Math.max(0, maxSquadSize - selectedGks.length));
        const selected = [...selectedGks, ...selectedOutfield];

        batchOut.push({ teamName, baseOvr, selected });
      }
      return batchOut;
    },
  );

  const workerResults = await Promise.all(workers);
  const allTeamBuckets = workerResults.flat();

  // Posições detalhadas: combina a ESPN (setor) com o FotMob (detalhe e lado).
  const tsdbStats = { teams: 0, teamsFound: 0, players: 0, matched: 0, changed: 0 };
  if (enrichPositions) {
    const isRealFetch = fetchImpl === globalThis.fetch;
    const tsdbDelay = tsdbDelayMs ?? (isRealFetch ? 1500 : 0);
    const debugTeam = normalizeForDebug(process.env.POSITION_DEBUG_TEAM || "");
    const fetchJson = async (url) => {
      if (tsdbDelay > 0) await sleep(tsdbDelay);
      return fetchJsonBestEffort(url, { fetchImpl, retries });
    };
    const fetchText = async (url) => {
      if (tsdbDelay > 0) await sleep(tsdbDelay);
      return fetchTextBestEffort(url, { fetchImpl });
    };
    for (const bucket of allTeamBuckets) {
      tsdbStats.teams++;
      const tsdbPlayers = await PositionEnrichment.fetchFotmobSquad(bucket.teamName, { fetchJson, fetchText });
      const debug = debugTeam && normalizeForDebug(bucket.teamName).includes(debugTeam);
      if (tsdbPlayers.length > 0) tsdbStats.teamsFound++;
      const entries = [];
      for (const item of bucket.selected) {
        tsdbStats.players++;
        const athlete = item.athlete;
        const tsdb = PositionEnrichment.matchTsdbPlayer(item.fullName, tsdbPlayers);
        if (tsdb) tsdbStats.matched++;
        const detailed = Boolean(
          PositionEnrichment.parsePositionText(athlete?.position?.displayName || "")?.pos,
        );
        const resolved = PositionEnrichment.resolvePosition(
          { pos: item.posInfo.pos, detailed },
          tsdb,
        );
        if (debug) {
          console.log(
            `      [debug] ${item.fullName}: ESPN ${item.posInfo.pos}${detailed ? " (detalhada)" : ""}` +
              ` | FotMob ${tsdb ? `${tsdb.strPlayer} ${JSON.stringify(tsdb.positions)}` : "não encontrado"}` +
              ` | resultado ${resolved.pos}${resolved.needsSide ? " (lado a definir)" : ""}`,
          );
        }
        const side = String(tsdb?.strSide || "").toLowerCase();
        item.tsdbFoot = side === "left" ? "Left" : side === "right" ? "Right" : null;
        entries.push({
          item,
          tsdb,
          pos: resolved.pos,
          needsSide: resolved.needsSide || null,
          foot: item.tsdbFoot || inferPreferredFoot(resolved.pos, item.fullName),
        });
      }
      PositionEnrichment.balanceSides(entries);
      // Secundárias: a padrão da posição + as outras que o FotMob lista
      for (const e of entries) {
        e.foot = e.item.tsdbFoot || inferPreferredFoot(e.pos, e.item.fullName);
        e.name = e.item.fullName;
        e.ovr = estimateOvrFromEspn(bucket.baseOvr, e.item.athlete, {
          minOvr: leagueDef.minOvr ?? 56,
          maxOvr: leagueDef.maxOvr ?? 80,
        });
        const fromSource = (e.tsdb?.positions || [])
          .map((t) => PositionEnrichment.parsePositionText(t)?.pos)
          .filter(Boolean);
        const base = ALT_POSITION_FOR[e.pos] ?? e.item.posInfo.alt;
        e.alt = [...new Set([base, ...fromSource].filter((p) => p && p !== e.pos))];
      }
      const covered = PositionEnrichment.ensureWideCoverage(entries);
      if (covered.length) {
        tsdbStats.covered = (tsdbStats.covered || 0) + covered.length;
        tsdbStats.clubsCovered = (tsdbStats.clubsCovered || 0) + 1;
      }
      const changes = [];
      for (const e of entries) {
        if (e.pos !== e.item.posInfo.pos) {
          tsdbStats.changed++;
          changes.push(`${e.item.fullName} ${e.item.posInfo.pos}->${e.pos}`);
        }
        e.item.posInfo = { pos: e.pos, alt: e.alt.join(", ") };
      }
      if (covered.length) {
        console.log(
          `   [cobertura] ${bucket.teamName}: ` + covered.map((c) => `${c.name} (${c.from}) também ${c.role}`).join(", "),
        );
      }
      console.log(
        `   [posições] ${bucket.teamName}: FotMob ${tsdbPlayers.fotmobTeam ? `"${tsdbPlayers.fotmobTeam}" ` : ""}${tsdbPlayers.length} jogadores` +
          (tsdbPlayers.fotmobCandidates ? ` | clube não achado; busca: ${tsdbPlayers.fotmobCandidates.join("; ") || "nada"}` : "") +
          (changes.length ? ` | ${changes.join(", ")}` : " | sem mudanças"),
      );
    }
    console.log(
      `   FotMob (${leagueDef.leagueName}): ${tsdbStats.teamsFound}/${tsdbStats.teams} clubes, ` +
        `${tsdbStats.matched}/${tsdbStats.players} jogadores encontrados, ${tsdbStats.changed} posições ajustadas, ` +
        `${tsdbStats.covered || 0} funções de lado cobertas em ${tsdbStats.clubsCovered || 0} clubes.`,
    );
  }

  const outRows = [];

  for (const { teamName, baseOvr, selected } of allTeamBuckets) {
    for (const item of selected) {
      const { athlete, fullName, nation, posInfo } = item;

      const ovr = estimateOvrFromEspn(baseOvr, athlete, {
        minOvr: leagueDef.minOvr ?? 56,
        maxOvr: leagueDef.maxOvr ?? 80,
      });
      const st = buildSynthesizedStats(posInfo.pos, ovr);
      const heightCm = Number(athlete?.height) > 0 ? Math.round(Number(athlete.height) * 2.54) : "";
      const weightKg = Number(athlete?.weight) > 0 ? Math.round(Number(athlete.weight) * 0.453592) : "";

      outRows.push(
        buildCsvRowFromValues(outRows.length, {
          Rank: outRows.length + 1,
          Name: fullName,
          OVR: ovr,
          PAC: st.pac,
          SHO: st.sho,
          PAS: st.pas,
          DRI: st.dri,
          DEF: st.def,
          PHY: st.phy,
          Acceleration: st.acc,
          "Sprint Speed": st.spr,
          Positioning: st.posit,
          Finishing: st.fin,
          "Shot Power": st.shotP,
          "Long Shots": st.longS,
          Volleys: st.vol,
          Penalties: st.pen,
          Vision: st.vis,
          Crossing: st.cro,
          "Free Kick Accuracy": st.fk,
          "Short Passing": st.shortP,
          "Long Passing": st.longP,
          Curve: st.cur,
          Dribbling: st.driDet,
          Agility: st.agi,
          Balance: st.bal,
          Reactions: st.rea,
          "Ball Control": st.ballC,
          Composure: st.comp,
          Interceptions: st.inter,
          "Heading Accuracy": st.head,
          "Def Awareness": st.defAw,
          "Standing Tackle": st.standT,
          "Sliding Tackle": st.slideT,
          Jumping: st.jump,
          Stamina: st.sta,
          Strength: st.str,
          Aggression: st.agg,
          Position: posInfo.pos,
          "Weak foot": 3,
          "Skill moves": posInfo.pos === "GK" ? 1 : 3,
          "Preferred foot": item.tsdbFoot || inferPreferredFoot(posInfo.pos, fullName),
          Height: heightCm ? formatHeight(heightCm) : "",
          Weight: weightKg ? formatWeight(weightKg) : "",
          "Alternative positions": posInfo.alt,
          Age: Number.isFinite(Number(athlete?.age)) && Number(athlete.age) > 0 ? Number(athlete.age) : 25,
          Nation: nation,
          League: leagueDef.leagueName,
          Team: teamName,
          "play style": inferPlayStyles(posInfo.pos, fullName),
          url: athlete?.links?.[0]?.href || "",
          "GK Diving": st.gkDiv,
          "GK Handling": st.gkHan,
          "GK Kicking": st.gkKic,
          "GK Positioning": st.gkPos,
          "GK Reflexes": st.gkRef,
          Gender: "M",
        }),
      );
    }
  }

  return {
    leagueName: leagueDef.leagueName,
    rows: outRows,
    teamsFetched: allTeamBuckets.length,
    playersGenerated: outRows.length,
    matchedFromCsv: 0,
  };
}

/**
 * Coleta ligas brasileiras API-Native (Série A + Série B via ESPN),
 * 100% das APIs sem comparativo com a base EA FC.
 */
async function fetchBrasileiraoRowsFromEspn({
  leagues = API_NATIVE_LEAGUES,
  concurrency = 5,
  retries = 1,
  maxSquadSize = 30,
  fetchImpl = globalThis.fetch,
  enrichPositions = true,
  tsdbDelayMs = null,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("fetch indisponível para coletar ligas do Brasil.");
  }

  const allRows = [];
  let teamsFetched = 0;
  let playersGenerated = 0;
  const byLeague = {};

  for (const leagueDef of leagues) {
    const res = await fetchApiNativeLeagueFromEspn(leagueDef, {
      concurrency,
      retries,
      maxSquadSize,
      fetchImpl,
      enrichPositions,
      tsdbDelayMs,
    });
    allRows.push(...res.rows);
    teamsFetched += res.teamsFetched;
    playersGenerated += res.playersGenerated;
    byLeague[leagueDef.leagueName] = {
      teamsFetched: res.teamsFetched,
      playersGenerated: res.playersGenerated,
    };
  }

  return {
    rows: allRows,
    teamsFetched,
    playersGenerated,
    matchedFromCsv: 0,
    byLeague,
  };
}

/**
 * Remove linhas antigas das ligas API-Native (Série A e Série B) e anexa as novas (idempotente),
 * renumerando os índices iniciais.
 */
function mergeBrasileiraoIntoRows(rows, brRows, headers = CANONICAL_HEADERS) {
  const idxLeague = headers.indexOf("League");
  const idxBlank = headers.indexOf("");
  const idxUnnamed = headers.indexOf("Unnamed: 0");

  const replacedLeagues = new Set([
    "brasileirao serie a",
    "brasileirao serie b",
  ]);
  for (const row of brRows || []) {
    const ln = normalizeString(row?.[idxLeague]);
    if (ln) replacedLeagues.add(ln);
  }

  const filtered = (rows || []).filter(
    (r) => !replacedLeagues.has(normalizeString(r[idxLeague])),
  );
  const merged = [...filtered, ...(brRows || [])];

  merged.forEach((row, idx) => {
    if (idxBlank !== -1) row[idxBlank] = idx;
    if (idxUnnamed !== -1) row[idxUnnamed] = idx;
  });

  return merged;
}

module.exports = {
  CONMEBOL_NATION_TO_LEAGUE,
  CONMEBOL_CLUB_LEAGUES,
  BRASILEIRAO_CLUB_BASE_OVR,
  BRASILEIRAO_SERIE_B_CLUB_BASE_OVR,
  API_NATIVE_LEAGUES,
  organizeSouthAmericanLeagues,
  fetchApiNativeLeagueFromEspn,
  fetchBrasileiraoRowsFromEspn,
  mergeBrasileiraoIntoRows,
  estimateOvrFromEspn,
  inferEaPositionFromEspn,
  inferPreferredFoot,
  inferPlayStyles,
};
