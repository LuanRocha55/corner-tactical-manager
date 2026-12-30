const fs = require("fs");
const path = require("path");
const {
  normalizeString,
  parseCSVLine,
  buildColumnIndex,
  generateFromCsv,
  calculateMarketValue,
  posMap,
} = require("./gerador.js");
const { API_NATIVE_LEAGUES } = require("./organize_south_america.js");

const API_NATIVE_LEAGUE_SET = new Set(
  API_NATIVE_LEAGUES.map((l) => normalizeString(l.leagueName)),
);

function isApiNativeLeagueName(leagueName) {
  return API_NATIVE_LEAGUE_SET.has(normalizeString(leagueName || ""));
}

// Chave gratuita = "123". Com plano pago, defina o secret THESPORTSDB_KEY no repo.
const THESPORTSDB_KEY = (process.env.THESPORTSDB_KEY || "123").trim();
const THESPORTSDB_BASE = `https://www.thesportsdb.com/api/v1/json/${encodeURIComponent(THESPORTSDB_KEY)}`;
const API_FOOTBALL_BASE = "https://v3.football.api-sports.io";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const clampStat = (val, def = 65) => {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return Math.max(10, Math.min(99, Math.round(def)));
  return Math.max(10, Math.min(99, Math.round(n)));
};

function normText(str) {
  return normalizeString(str)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mapGenericPosition(posText) {
  const t = normText(posText);
  if (!t) return "MC";
  if (t.includes("goalkeeper") || t === "gk" || t === "gol") return "GOL";
  if (t.includes("left back") || t.includes("left wing back")) return "LE";
  if (t.includes("right back") || t.includes("right wing back")) return "LD";
  if (t.includes("defender") || t.includes("back")) return "ZE";
  if (t.includes("defensive mid")) return "VOL";
  if (t.includes("attacking mid")) return "MEI";
  if (t.includes("left wing")) return "PE";
  if (t.includes("right wing")) return "PD";
  if (t.includes("left mid")) return "ME";
  if (t.includes("right mid")) return "MD";
  if (t.includes("midfield")) return "MC";
  if (
    t.includes("forward") ||
    t.includes("striker") ||
    t.includes("attacker") ||
    t.includes("winger")
  ) {
    return "CA";
  }
  const upper = String(posText || "").trim().toUpperCase();
  return posMap[upper]?.[0] || "MC";
}

function defaultStatsForPlayer(aptitudes, ovr) {
  const isGK = aptitudes.includes("GOL");
  if (isGK) {
    return {
      alc: clampStat(ovr),
      seg: clampStat(ovr),
      esp: clampStat(ovr),
      ref: clampStat(ovr),
      pos: clampStat(ovr),
      vel: 45,
      sta: 80,
    };
  }
  return {
    vel: clampStat(ovr),
    fin: clampStat(ovr),
    pas: clampStat(ovr),
    dri: clampStat(ovr),
    def: clampStat(ovr),
    fis: clampStat(ovr),
    sta: 78,
  };
}

function defaultDetailedStats(ovr) {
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

function rebalanceSquad(players) {
  const sorted = [...(players || [])]
    .filter((p) => p && p.name)
    .sort((a, b) => (Number(b.ovr ?? b.rating) || 0) - (Number(a.ovr ?? a.rating) || 0));

  const usedNumbers = new Set();
  const bestGk = sorted.find((p) => (p.aptitude?.[0] === "GOL" || p.aptitude?.[0] === "GL"));
  const starterIdxSet = new Set();

  if (bestGk) starterIdxSet.add(sorted.indexOf(bestGk));
  for (let i = 0; i < sorted.length && starterIdxSet.size < 11; i++) {
    if (!starterIdxSet.has(i) && sorted[i].aptitude?.[0] !== "GOL" && sorted[i].aptitude?.[0] !== "GL") {
      starterIdxSet.add(i);
    }
  }
  for (let i = 0; i < sorted.length && starterIdxSet.size < 11; i++) {
    starterIdxSet.add(i);
  }

  let captainAssigned = false;
  return sorted.map((p, idx) => {
    const ovr = clampStat(p.ovr ?? p.rating ?? 75, 75);
    const age = parseInt(p.age, 10) || 25;
    const aptitudes = Array.isArray(p.aptitude) && p.aptitude.length > 0
      ? p.aptitude.map((pos) => (pos === "GL" ? "GOL" : pos))
      : ["MC"];

    let num = parseInt(p.number, 10);
    if (!Number.isFinite(num) || num <= 0 || usedNumbers.has(num)) {
      num = idx + 1;
      while (usedNumbers.has(num)) num++;
    }
    usedNumbers.add(num);

    const isStarter = starterIdxSet.has(idx);
    const isCaptain = isStarter && !captainAssigned;
    if (isCaptain) captainAssigned = true;

    return {
      ...p,
      id: idx + 1,
      number: num,
      ovr,
      rating: ovr,
      marketValue: calculateMarketValue(ovr, age),
      status: isStarter ? "titular" : "reserva",
      aptitude: aptitudes,
      age,
      foot: p.foot || "Destro",
      captain: isCaptain,
      nationality: p.nationality || "INT",
      playstyles: Array.isArray(p.playstyles)
        ? p.playstyles
        : aptitudes.includes("GOL")
          ? ["Goleiro Defensivo"]
          : ["Meia Versátil"],
      stats: p.stats || defaultStatsForPlayer(aptitudes, ovr),
      detailedStats: p.detailedStats || defaultDetailedStats(ovr),
    };
  });
}

function calcTeamOvr(squad) {
  const titulares = (squad || []).filter((p) => p.status === "titular");
  const base = titulares.length > 0 ? titulares : squad || [];
  if (base.length === 0) return 75;
  return Math.round(
    base.reduce((acc, p) => acc + (Number(p.ovr ?? p.rating) || 75), 0) / base.length,
  );
}

function buildTeamDiff(prevTeamJson, nextTeamJson) {
  const prevSquad = prevTeamJson?.squad || [];
  const nextSquad = nextTeamJson?.squad || [];
  const prevNames = new Map(prevSquad.map((p) => [normText(p.name), p.name]));
  const nextNames = new Map(nextSquad.map((p) => [normText(p.name), p.name]));

  const added = [];
  const removed = [];
  for (const [k, name] of nextNames.entries()) {
    if (!prevNames.has(k)) added.push(name);
  }
  for (const [k, name] of prevNames.entries()) {
    if (!nextNames.has(k)) removed.push(name);
  }

  return {
    teamName: nextTeamJson?.matchInfo?.home || prevTeamJson?.matchInfo?.home || "Time",
    prevCount: prevSquad.length,
    nextCount: nextSquad.length,
    prevOvr: calcTeamOvr(prevSquad),
    nextOvr: calcTeamOvr(nextSquad),
    added,
    removed,
  };
}

function loadCsvIndex(csvPath) {
  if (!csvPath || !fs.existsSync(csvPath)) {
    return { rows: [], cols: null };
  }
  const clean = fs
    .readFileSync(csvPath, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
  const lines = clean.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { rows: [], cols: null };

  const first = lines[0];
  const sep = first.includes(";") ? ";" : first.includes("\t") ? "\t" : ",";
  const headers = parseCSVLine(first, sep);
  const cols = buildColumnIndex(headers);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = parseCSVLine(lines[i], sep);
    const name = cols.idxName !== -1 ? vals[cols.idxName] : "";
    if (!name) continue;
    rows.push({
      raw: vals,
      nameNorm: normText(name),
      clubNorm: cols.idxClub !== -1 ? normText(vals[cols.idxClub]) : "",
    });
  }
  return { rows, cols };
}

function findBestCsvRow(playerName, teamName, csvIndex) {
  if (!csvIndex || !csvIndex.rows || csvIndex.rows.length === 0) return null;
  const targetNorm = normText(playerName);
  const teamNorm = normText(teamName);
  if (!targetNorm) return null;

  const isSameClub = (m) =>
    Boolean(
      teamNorm &&
        m.clubNorm &&
        (m.clubNorm === teamNorm || m.clubNorm.includes(teamNorm) || teamNorm.includes(m.clubNorm)),
    );

  const parts = targetNorm.split(" ").filter(Boolean);
  const exact = csvIndex.rows.filter((r) => r.nameNorm === targetNorm);
  if (exact.length > 0) {
    const sameClubExact = exact.filter(isSameClub);
    if (sameClubExact.length === 1) return sameClubExact[0].raw;
    if (sameClubExact.length > 1) return sameClubExact[0].raw;
    // Fora do mesmo clube: só aceita nome composto unívoco
    if (parts.length >= 2 && exact.length === 1) return exact[0].raw;
    return null;
  }

  if (parts.length >= 2 && teamNorm) {
    const first = parts[0];
    const last = parts[parts.length - 1];
    if (last.length >= 3) {
      const abbrev = csvIndex.rows.filter((r) => {
        if (!isSameClub(r)) return false;
        const rp = r.nameNorm.split(" ").filter(Boolean);
        if (rp.length < 2) return false;
        const isAbbrev = first.length <= 2 || rp[0].length <= 2;
        return isAbbrev && rp[0][0] === first[0] && rp[rp.length - 1] === last;
      });
      if (abbrev.length === 1) return abbrev[0].raw;
    }
  }
  return null;
}

function extractAptitudesFromCsvRow(raw, cols) {
  const list = [];
  const push = (str) => {
    if (!str) return;
    String(str)
      .replace(/"/g, "")
      .split(",")
      .forEach((p) => {
        const mapped = posMap[p.trim().toUpperCase()];
        if (mapped) {
          mapped.forEach((m) => {
            if (!list.includes(m)) list.push(m);
          });
        }
      });
  };
  if (cols.idxPos !== -1) push(raw[cols.idxPos]);
  if (cols.idxAltPos !== -1) push(raw[cols.idxAltPos]);
  return list.length > 0 ? list : null;
}

function enrichPlayersFromCsv(livePlayers, teamName, baseTeamOvr = 75, csvIndex = null) {
  const cols = csvIndex?.cols || null;
  const parseCol = (raw, idx, fallback) => {
    if (!raw || idx === -1 || raw[idx] === undefined || raw[idx] === "") return fallback;
    const n = parseInt(raw[idx], 10);
    return Number.isFinite(n) ? n : fallback;
  };

  const built = (livePlayers || []).map((p, idx) => {
    const csvRaw = cols ? findBestCsvRow(p.name, teamName, csvIndex) : null;
    const csvOvr = csvRaw ? parseCol(csvRaw, cols.idxOvr, null) : null;
    const liveRating = Number(p.rating);

    let ovr;
    if (csvOvr && csvOvr > 0) {
      ovr =
        Number.isFinite(liveRating) && liveRating > 0
          ? Math.round(csvOvr + Math.max(-4, Math.min(4, (liveRating - 6.8) * 3)))
          : csvOvr;
    } else if (Number.isFinite(liveRating) && liveRating > 0) {
      ovr = Math.max(50, Math.min(88, Math.round(62 + (liveRating - 6.0) * 14)));
    } else {
      ovr = Math.max(55, Math.min(82, Math.round(baseTeamOvr - 3)));
    }
    ovr = clampStat(ovr, baseTeamOvr);

    const csvAptitudes = csvRaw && cols ? extractAptitudesFromCsvRow(csvRaw, cols) : null;
    const aptitudes = csvAptitudes || [mapGenericPosition(p.position)];
    const isGK = aptitudes.includes("GOL");

    let stats;
    if (isGK && csvRaw && cols) {
      const alc = clampStat(parseCol(csvRaw, cols.idxDiv, ovr), ovr);
      const seg = clampStat(parseCol(csvRaw, cols.idxHan, ovr), ovr);
      const ref = clampStat(parseCol(csvRaw, cols.idxRef, ovr), ovr);
      const pos = clampStat(parseCol(csvRaw, cols.idxPosGk, ovr), ovr);
      stats = {
        alc,
        seg,
        esp: clampStat(Math.round((ref + alc) / 2), ovr),
        ref,
        pos,
        vel: clampStat(parseCol(csvRaw, cols.idxSpd, 45), 45),
        sta: clampStat(parseCol(csvRaw, cols.idxSta, 80), 80),
      };
    } else if (!isGK && csvRaw && cols) {
      stats = {
        vel: clampStat(parseCol(csvRaw, cols.idxPac, ovr), ovr),
        fin: clampStat(parseCol(csvRaw, cols.idxSho, ovr), ovr),
        pas: clampStat(parseCol(csvRaw, cols.idxPas, ovr), ovr),
        dri: clampStat(parseCol(csvRaw, cols.idxDri, ovr), ovr),
        def: clampStat(parseCol(csvRaw, cols.idxDef, ovr), ovr),
        fis: clampStat(parseCol(csvRaw, cols.idxPhy, ovr), ovr),
        sta: clampStat(parseCol(csvRaw, cols.idxSta, 78), 78),
      };
    } else {
      stats = defaultStatsForPlayer(aptitudes, ovr);
    }

    const detailedStats =
      csvRaw && cols
        ? {
            acceleration: clampStat(parseCol(csvRaw, cols.idxAcc, ovr), ovr),
            sprintSpeed: clampStat(parseCol(csvRaw, cols.idxSpr, ovr), ovr),
            positioning: clampStat(parseCol(csvRaw, cols.idxPosit, ovr), ovr),
            finishing: clampStat(parseCol(csvRaw, cols.idxFinish, ovr), ovr),
            shotPower: clampStat(parseCol(csvRaw, cols.idxShotP, ovr), ovr),
            longShots: clampStat(parseCol(csvRaw, cols.idxLongS, ovr), ovr),
            volleys: clampStat(parseCol(csvRaw, cols.idxVolleys, ovr), ovr),
            penalties: clampStat(parseCol(csvRaw, cols.idxPenalties, ovr), ovr),
            vision: clampStat(parseCol(csvRaw, cols.idxVision, ovr), ovr),
            crossing: clampStat(parseCol(csvRaw, cols.idxCrossing, ovr), ovr),
            freeKickAccuracy: clampStat(parseCol(csvRaw, cols.idxFKAcc, ovr), ovr),
            shortPassing: clampStat(parseCol(csvRaw, cols.idxShortP, ovr), ovr),
            longPassing: clampStat(parseCol(csvRaw, cols.idxLongP, ovr), ovr),
            curve: clampStat(parseCol(csvRaw, cols.idxCurve, ovr), ovr),
            dribbling: clampStat(parseCol(csvRaw, cols.idxDribblingDet, ovr), ovr),
            agility: clampStat(parseCol(csvRaw, cols.idxAgi, ovr), ovr),
            balance: clampStat(parseCol(csvRaw, cols.idxBal, ovr), ovr),
            reactions: clampStat(parseCol(csvRaw, cols.idxRea, ovr), ovr),
            ballControl: clampStat(parseCol(csvRaw, cols.idxBallC, ovr), ovr),
            composure: clampStat(parseCol(csvRaw, cols.idxComp, ovr), ovr),
            interceptions: clampStat(parseCol(csvRaw, cols.idxInt, ovr), ovr),
            headingAccuracy: clampStat(parseCol(csvRaw, cols.idxHead, ovr), ovr),
            defAwareness: clampStat(parseCol(csvRaw, cols.idxDefAw, ovr), ovr),
            standingTackle: clampStat(parseCol(csvRaw, cols.idxStandT, ovr), ovr),
            slidingTackle: clampStat(parseCol(csvRaw, cols.idxSlideT, ovr), ovr),
            jumping: clampStat(parseCol(csvRaw, cols.idxJump, ovr), ovr),
            stamina: clampStat(parseCol(csvRaw, cols.idxSta, 78), 78),
            strength: clampStat(parseCol(csvRaw, cols.idxStr, ovr), ovr),
            aggression: clampStat(parseCol(csvRaw, cols.idxAgg, ovr), ovr),
          }
        : defaultDetailedStats(ovr);

    const age =
      csvRaw && cols && cols.idxAge !== -1
        ? parseCol(csvRaw, cols.idxAge, p.age || 25)
        : p.age || 25;

    const footRaw =
      csvRaw && cols && cols.idxFoot !== -1 ? csvRaw[cols.idxFoot] : p.foot || "Right";
    const foot = String(footRaw).toLowerCase().includes("left") ||
      String(footRaw).toLowerCase().includes("canhot")
      ? "Canhoto"
      : "Destro";

    const playstylesRaw =
      csvRaw && cols && cols.idxPlayStyle !== -1 ? csvRaw[cols.idxPlayStyle] : "";
    const playstyles = playstylesRaw
      ? String(playstylesRaw)
          .replace(/"/g, "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : isGK
        ? ["Goleiro Defensivo"]
        : ["Meia Versátil"];

    return {
      id: idx + 1,
      number: parseInt(p.number, 10) || 0,
      name: (csvRaw && cols && cols.idxName !== -1 && csvRaw[cols.idxName]) || p.name,
      ovr,
      rating: ovr,
      aptitude: aptitudes,
      age,
      foot,
      nationality:
        (csvRaw && cols && cols.idxNat !== -1 && csvRaw[cols.idxNat]) ||
        p.nationality ||
        "INT",
      playstyles,
      stats,
      detailedStats,
    };
  });

  return rebalanceSquad(built);
}

async function fetchLiveTheSportsDB(teamName) {
  const res = await fetch(
    `${THESPORTSDB_BASE}/searchteams.php?t=${encodeURIComponent(teamName)}`,
  );
  if (!res.ok) throw new Error(`TheSportsDB HTTP ${res.status}`);
  const data = await res.json();
  const soccer = (data?.teams || []).filter(
    (t) => !t.strSport || String(t.strSport).toLowerCase() === "soccer",
  );
  if (soccer.length === 0) {
    throw new Error(`Time "${teamName}" não encontrado no TheSportsDB.`);
  }
  const targetNorm = normText(teamName);
  const team =
    soccer.find((t) => normText(t.strTeam) === targetNorm) ||
    soccer.find((t) => normText(t.strTeam).includes(targetNorm)) ||
    soccer[0];

  const plRes = await fetch(
    `${THESPORTSDB_BASE}/lookup_all_players.php?id=${encodeURIComponent(team.idTeam)}`,
  );
  if (!plRes.ok) throw new Error(`TheSportsDB players HTTP ${plRes.status}`);
  const plData = await plRes.json();
  const list = plData?.player || [];
  if (list.length === 0) {
    throw new Error(`Sem jogadores no TheSportsDB para "${team.strTeam}".`);
  }

  const year = new Date().getFullYear();
  return list
    .filter((p) => p && p.strPlayer)
    .map((p) => {
      let age = 25;
      if (p.dateBorn && /^\d{4}/.test(p.dateBorn)) {
        const by = parseInt(p.dateBorn.slice(0, 4), 10);
        if (by > 1970 && by < year) age = year - by;
      }
      return {
        name: p.strPlayer.trim(),
        position: p.strPosition || "MC",
        number: parseInt(p.strNumber, 10) || 0,
        age,
        nationality: p.strNationality || "INT",
        foot: String(p.strSide || "").toLowerCase() === "left" ? "Canhoto" : "Destro",
        rating: null,
      };
    });
}

async function fetchLiveApiFootball(teamName, apiKey, seasonStart = 2026) {
  if (!apiKey) throw new Error("API-Football requer --key=<chave> ou env FUT_API_KEY.");
  const headers = { "x-apisports-key": apiKey };
  const tRes = await fetch(
    `${API_FOOTBALL_BASE}/teams?search=${encodeURIComponent(teamName)}`,
    { headers },
  );
  if (!tRes.ok) throw new Error(`API-Football HTTP ${tRes.status}`);
  const tData = await tRes.json();
  if (tData?.errors && Object.keys(tData.errors).length > 0) {
    throw new Error(Object.values(tData.errors).join("; "));
  }
  const teamId = tData?.response?.[0]?.team?.id;
  if (!teamId) throw new Error(`Time "${teamName}" não encontrado na API-Football.`);

  const sqRes = await fetch(`${API_FOOTBALL_BASE}/players/squads?team=${teamId}`, {
    headers,
  });
  if (!sqRes.ok) throw new Error(`API-Football squads HTTP ${sqRes.status}`);
  const sqData = await sqRes.json();
  const players = sqData?.response?.[0]?.players || [];
  if (players.length === 0) throw new Error(`Sem elenco na API-Football para "${teamName}".`);

  const ratingMap = {};
  const nationMap = {};
  const candidateSeasons = [seasonStart, seasonStart - 1, seasonStart - 2];

  for (const season of candidateSeasons) {
    const seasonRows = [];
    for (let page = 1; page <= 2; page++) {
      const stRes = await fetch(
        `${API_FOOTBALL_BASE}/players?team=${teamId}&season=${season}&page=${page}`,
        { headers },
      );
      if (!stRes.ok) break;
      const stData = await stRes.json();
      const batch = stData?.response || [];
      if (batch.length === 0) break;
      seasonRows.push(...batch);
      if (batch.length < 20) break;
    }
    if (seasonRows.length > 0) {
      seasonRows.forEach((item) => {
        const pid = item?.player?.id;
        if (!pid) return;
        const r = parseFloat(item.statistics?.[0]?.games?.rating);
        if (Number.isFinite(r)) ratingMap[pid] = r;
        if (item.player?.nationality) nationMap[pid] = item.player.nationality;
      });
      break;
    }
  }

  return players.map((p) => ({
    name: p.name,
    position: p.position || "MC",
    number: p.number || 0,
    age: p.age || 25,
    nationality: nationMap[p.id] || "INT",
    foot: null,
    rating: ratingMap[p.id] ?? null,
  }));
}

function loadTeamsList(listPath) {
  if (!fs.existsSync(listPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(listPath, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function findTeamEntry(teamsList, teamName) {
  const target = normText(teamName);
  return (
    teamsList.find((t) => normText(t.name) === target) ||
    teamsList.find((t) => normText(t.name).includes(target)) ||
    null
  );
}

function resolveTeamTargets({ teamName, leagueName, listPath }) {
  const teamsList = loadTeamsList(listPath);
  if (leagueName) {
    const targetLeague = normText(leagueName);
    const matches = teamsList.filter((t) => normText(t.league).includes(targetLeague));
    if (matches.length === 0) {
      throw new Error(`Nenhum time encontrado para a liga "${leagueName}".`);
    }
    return { teamsList, targets: matches };
  }
  if (!teamName) {
    throw new Error("Informe --team=\"Nome do Clube\" ou --league=\"Nome da Liga\".");
  }
  const existing = findTeamEntry(teamsList, teamName);
  if (existing) return { teamsList, targets: [existing] };

  const slug = teamName.toLowerCase().replace(/[^a-z0-9]/g, "") || "team";
  return {
    teamsList,
    targets: [{ name: teamName, file: `${slug}.json`, league: "Amistoso", ovr: 75 }],
  };
}

async function runLiveSync({
  source,
  teamName,
  leagueName,
  csvPath,
  outDir,
  listPath,
  apiKey,
  season = 2026,
  delayMs = 1200,
  dryRun = false,
}) {
  const { teamsList, targets } = resolveTeamTargets({ teamName, leagueName, listPath });
  const csvIndex = csvPath ? loadCsvIndex(csvPath) : null;
  const diffs = [];

  if (!dryRun && !fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  for (let i = 0; i < targets.length; i++) {
    const entry = targets[i];
    if (i > 0 && delayMs > 0) await sleep(delayMs);

    const filePath = path.join(outDir, entry.file);
    let prevJson = null;
    if (fs.existsSync(filePath)) {
      try {
        prevJson = JSON.parse(fs.readFileSync(filePath, "utf8"));
      } catch {
        prevJson = null;
      }
    }

    const livePlayers =
      source === "apifootball"
        ? await fetchLiveApiFootball(entry.name, apiKey, season)
        : await fetchLiveTheSportsDB(entry.name);

    const useCsvIndex = isApiNativeLeagueName(entry.league) ? null : csvIndex;
    const nextSquad = enrichPlayersFromCsv(
      livePlayers,
      entry.name,
      entry.ovr || 75,
      useCsvIndex,
    );
    const nextOvr = calcTeamOvr(nextSquad);
    const nextJson = {
      matchInfo: {
        home: entry.name,
        away: prevJson?.matchInfo?.away || "Adversário",
        tournament: entry.league || prevJson?.matchInfo?.tournament || "Amistoso",
        group: prevJson?.matchInfo?.group || "",
      },
      squad: nextSquad,
    };

    const diff = buildTeamDiff(prevJson, nextJson);
    diffs.push(diff);

    if (!dryRun) {
      fs.writeFileSync(filePath, JSON.stringify(nextJson, null, 2));
      const idx = teamsList.findIndex((t) => t.file === entry.file);
      const updatedEntry = {
        name: entry.name,
        file: entry.file,
        league: entry.league || nextJson.matchInfo.tournament,
        ovr: nextOvr,
      };
      if (idx !== -1) teamsList[idx] = updatedEntry;
      else teamsList.push(updatedEntry);
    }
  }

  if (!dryRun) {
    teamsList.sort((a, b) => a.name.localeCompare(b.name));
    const listDir = path.dirname(listPath);
    if (!fs.existsSync(listDir)) fs.mkdirSync(listDir, { recursive: true });
    fs.writeFileSync(listPath, JSON.stringify(teamsList, null, 2));
  }

  return { diffs, dryRun };
}

function loadTeamByNameOrFile(teamName, outDir, teamsList) {
  const entry = findTeamEntry(teamsList, teamName);
  const fileName =
    entry?.file || `${String(teamName).toLowerCase().replace(/[^a-z0-9]/g, "")}.json`;
  const filePath = path.join(outDir, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Arquivo de time não encontrado para "${teamName}" (${filePath}).`);
  }
  const json = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return { entry: entry || { name: json?.matchInfo?.home || teamName, file: fileName, league: json?.matchInfo?.tournament || "Amistoso", ovr: 75 }, filePath, json };
}

function findPlayerIndex(squad, playerName) {
  const target = normText(playerName);
  let idx = (squad || []).findIndex((p) => normText(p.name) === target);
  if (idx !== -1) return idx;
  const partials = (squad || [])
    .map((p, i) => ({ i, norm: normText(p.name) }))
    .filter((item) => item.norm.includes(target) || target.includes(item.norm));
  return partials.length === 1 ? partials[0].i : -1;
}

/**
 * Aplica um patch declarativo (transfers, updates, additions, removals)
 * diretamente nos arquivos JSON dos clubes e recalcula OVR no teamsList.json.
 */
function applyTransferPatch({
  patchData,
  outDir = path.join(__dirname, "../data/teams"),
  listPath = path.join(__dirname, "../data/teamsList.json"),
  dryRun = false,
}) {
  if (!patchData || typeof patchData !== "object") {
    throw new Error("Patch JSON inválido.");
  }

  const teamsList = loadTeamsList(listPath);
  const loadedTeams = new Map();
  const originalSnapshots = new Map();

  const getTeamState = (teamName) => {
    const key = normText(teamName);
    if (loadedTeams.has(key)) return loadedTeams.get(key);
    const loaded = loadTeamByNameOrFile(teamName, outDir, teamsList);
    originalSnapshots.set(key, JSON.parse(JSON.stringify(loaded.json)));
    loadedTeams.set(key, loaded);
    return loaded;
  };

  const summary = {
    transfersApplied: 0,
    updatesApplied: 0,
    additionsApplied: 0,
    removalsApplied: 0,
    warnings: [],
    diffs: [],
    dryRun,
  };

  for (const tr of patchData.transfers || []) {
    if (!tr?.player || !tr?.from || !tr?.to) continue;
    const fromState = getTeamState(tr.from);
    const toState = getTeamState(tr.to);
    const pIdx = findPlayerIndex(fromState.json.squad, tr.player);
    if (pIdx === -1) {
      summary.warnings.push(`Transferência ignorada: "${tr.player}" não encontrado em "${tr.from}".`);
      continue;
    }

    const [moved] = fromState.json.squad.splice(pIdx, 1);
    const cloned = JSON.parse(JSON.stringify(moved));
    if (tr.number !== undefined) cloned.number = tr.number;
    if (tr.ovr !== undefined) {
      cloned.ovr = clampStat(tr.ovr, cloned.ovr);
      cloned.rating = cloned.ovr;
    }
    if (tr.age !== undefined) cloned.age = parseInt(tr.age, 10) || cloned.age;
    if (Array.isArray(tr.aptitude) && tr.aptitude.length > 0) {
      cloned.aptitude = tr.aptitude;
    }

    const existingDestIdx = findPlayerIndex(toState.json.squad, cloned.name);
    if (existingDestIdx !== -1) {
      toState.json.squad[existingDestIdx] = cloned;
    } else {
      toState.json.squad.push(cloned);
    }
    summary.transfersApplied++;
  }

  for (const upd of patchData.updates || []) {
    if (!upd?.team || !upd?.player) continue;
    const state = getTeamState(upd.team);
    const pIdx = findPlayerIndex(state.json.squad, upd.player);
    if (pIdx === -1) {
      summary.warnings.push(`Update ignorado: "${upd.player}" não encontrado em "${upd.team}".`);
      continue;
    }
    const p = state.json.squad[pIdx];
    const oldOvr = clampStat(p.ovr ?? p.rating ?? 75, 75);
    if (upd.ovr !== undefined) {
      const nextOvr = clampStat(upd.ovr, oldOvr);
      const delta = nextOvr - oldOvr;
      p.ovr = nextOvr;
      p.rating = nextOvr;
      if (p.stats && delta !== 0 && !upd.stats) {
        Object.keys(p.stats).forEach((k) => {
          if (k !== "sta") p.stats[k] = clampStat(p.stats[k] + delta, nextOvr);
        });
      }
    }
    if (upd.age !== undefined) p.age = parseInt(upd.age, 10) || p.age;
    if (upd.number !== undefined) p.number = parseInt(upd.number, 10) || p.number;
    if (Array.isArray(upd.aptitude) && upd.aptitude.length > 0) {
      p.aptitude = upd.aptitude;
    }
    if (upd.stats && typeof upd.stats === "object") {
      p.stats = { ...(p.stats || {}), ...upd.stats };
    }
    summary.updatesApplied++;
  }

  for (const add of patchData.additions || []) {
    if (!add?.team || !add?.player?.name) continue;
    const state = getTeamState(add.team);
    const src = add.player;
    const ovr = clampStat(src.ovr ?? 70, 70);
    const aptitudes = Array.isArray(src.aptitude) && src.aptitude.length > 0
      ? src.aptitude
      : ["MC"];
    const newPlayer = {
      id: state.json.squad.length + 1,
      number: parseInt(src.number, 10) || 0,
      name: src.name,
      ovr,
      rating: ovr,
      aptitude: aptitudes,
      age: parseInt(src.age, 10) || 20,
      foot: src.foot || "Destro",
      nationality: src.nationality || "INT",
      playstyles: Array.isArray(src.playstyles) ? src.playstyles : [],
      stats: src.stats || defaultStatsForPlayer(aptitudes, ovr),
      detailedStats: src.detailedStats || defaultDetailedStats(ovr),
    };
    const existingIdx = findPlayerIndex(state.json.squad, newPlayer.name);
    if (existingIdx !== -1) state.json.squad[existingIdx] = newPlayer;
    else state.json.squad.push(newPlayer);
    summary.additionsApplied++;
  }

  for (const rem of patchData.removals || []) {
    if (!rem?.team || !rem?.player) continue;
    const state = getTeamState(rem.team);
    const pIdx = findPlayerIndex(state.json.squad, rem.player);
    if (pIdx === -1) {
      summary.warnings.push(`Remoção ignorada: "${rem.player}" não encontrado em "${rem.team}".`);
      continue;
    }
    state.json.squad.splice(pIdx, 1);
    summary.removalsApplied++;
  }

  for (const [key, state] of loadedTeams.entries()) {
    state.json.squad = rebalanceSquad(state.json.squad);
    const nextOvr = calcTeamOvr(state.json.squad);
    const prevJson = originalSnapshots.get(key);
    summary.diffs.push(buildTeamDiff(prevJson, state.json));

    if (!dryRun) {
      fs.writeFileSync(state.filePath, JSON.stringify(state.json, null, 2));
      const idx = teamsList.findIndex((t) => t.file === state.entry.file);
      if (idx !== -1) {
        teamsList[idx].ovr = nextOvr;
      } else {
        teamsList.push({
          name: state.entry.name,
          file: state.entry.file,
          league: state.entry.league || "Amistoso",
          ovr: nextOvr,
        });
      }
    }
  }

  if (!dryRun && loadedTeams.size > 0) {
    teamsList.sort((a, b) => a.name.localeCompare(b.name));
    fs.writeFileSync(listPath, JSON.stringify(teamsList, null, 2));
  }

  return summary;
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

function printDiffSummary(diffs, dryRun) {
  diffs.forEach((d) => {
    console.log(
      `• ${d.teamName}: ${d.prevCount} → ${d.nextCount} jogadores | OVR ${d.prevOvr} → ${d.nextOvr}${dryRun ? " [DRY-RUN]" : ""}`,
    );
    if (d.added.length > 0) console.log(`  + Adicionados: ${d.added.join(", ")}`);
    if (d.removed.length > 0) console.log(`  - Removidos: ${d.removed.join(", ")}`);
  });
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const source = String(opts.source || "").toLowerCase();
  const dryRun = Boolean(opts["dry-run"]);
  const outDir = opts.out ? path.resolve(opts.out) : path.join(__dirname, "../data/teams");
  const listPath = opts.list
    ? path.resolve(opts.list)
    : path.join(__dirname, "../data/teamsList.json");
  const csvPath = opts.csv ? path.resolve(opts.csv) : path.join(__dirname, "../all_players.csv");

  if (!source || !["csv", "thesportsdb", "apifootball", "patch"].includes(source)) {
    console.log("Uso: node build_tools/update_squads.js --source=<csv|thesportsdb|apifootball|patch> [opções]");
    console.log('  CSV:         --source=csv --csv=./eafc26.csv [--team="Real Madrid"|TODOS] [--dry-run]');
    console.log('  TheSportsDB: --source=thesportsdb --team="Real Madrid" [--league="LALIGA EA SPORTS"] [--delay=1200] [--dry-run]');
    console.log('  API-Football:--source=apifootball --team="Arsenal" --key=SUA_CHAVE [--season=2026] [--delay=6500] [--dry-run]');
    console.log("  Patch:       --source=patch --patch=./build_tools/transfers_patch.example.json [--dry-run]");
    process.exit(1);
  }

  if (source === "csv") {
    const teamQuery = opts.team || "TODOS";
    const beforeList = loadTeamsList(listPath);
    const prevSnapshots = new Map();
    if (teamQuery !== "TODOS") {
      beforeList
        .filter((t) => normalizeString(t.name).includes(normalizeString(teamQuery)))
        .forEach((t) => {
          const p = path.join(outDir, t.file);
          if (fs.existsSync(p)) {
            try {
              prevSnapshots.set(t.file, JSON.parse(fs.readFileSync(p, "utf8")));
            } catch {
              // ignore
            }
          }
        });
    }
    const res = generateFromCsv({
      teamQuery,
      csvPath,
      outDir,
      listPath,
      dryRun,
    });
    console.log(
      `✅ CSV processado: ${res.teamsGenerated} times (${res.totalTeamsInList} no teamsList.json).${dryRun ? " [DRY-RUN]" : ""}`,
    );
    return;
  }

  if (source === "patch") {
    if (!opts.patch) throw new Error("Informe --patch=<arquivo.json>.");
    const patchPath = path.resolve(opts.patch);
    const patchData = JSON.parse(fs.readFileSync(patchPath, "utf8"));
    const summary = applyTransferPatch({ patchData, outDir, listPath, dryRun });
    console.log(
      `✅ Patch aplicado: ${summary.transfersApplied} transferências, ${summary.updatesApplied} atualizações, ${summary.additionsApplied} adições, ${summary.removalsApplied} remoções.${dryRun ? " [DRY-RUN]" : ""}`,
    );
    summary.warnings.forEach((w) => console.warn("⚠️", w));
    printDiffSummary(summary.diffs, dryRun);
    return;
  }

  const delayMs =
    opts.delay !== undefined
      ? parseInt(opts.delay, 10) || 0
      : source === "apifootball"
        ? 6500
        : 1200;
  const apiKey = opts.key || process.env.FUT_API_KEY || "";
  const season = parseInt(opts.season, 10) || 2026;

  const { diffs } = await runLiveSync({
    source,
    teamName: opts.team,
    leagueName: opts.league,
    csvPath: fs.existsSync(csvPath) ? csvPath : null,
    outDir,
    listPath,
    apiKey,
    season,
    delayMs,
    dryRun,
  });

  printDiffSummary(diffs, dryRun);
}

if (require.main === module) {
  main().catch((err) => {
    console.error("❌ Erro:", err.message);
    process.exit(1);
  });
}

module.exports = {
  applyTransferPatch,
  enrichPlayersFromCsv,
  buildTeamDiff,
  parseCliArgs,
  loadCsvIndex,
  runLiveSync,
};
