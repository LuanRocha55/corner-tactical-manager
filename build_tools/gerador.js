const fs = require("fs");
const path = require("path");

const FEM_LEAGUES = [
  "Liga F",
  "Barclays WSL",
  "NWSL",
  "Arkema PL",
  "GPFBL",
  "Calcio A Femminile",
  "Nederland Vrouwen Liga",
  "Sverige Liga",
  "Liga Portugal Feminino",
  "Ceska Liga Zen",
  "Česká Liga Žen",
  "Scottish Women's League",
  "Schweizer Damen Liga",
];

// Mapeamento de Posições: Inglês/FIFA -> Português/FutDashboard
const posMap = {
  GK: ["GOL"],
  GL: ["GOL"],
  GOL: ["GOL"],
  SW: ["ZE", "ZD"],
  CB: ["ZE", "ZD"],
  RCB: ["ZD", "ZE"],
  LCB: ["ZE", "ZD"],
  RB: ["LD"],
  LB: ["LE"],
  RWB: ["LD", "MD"],
  LWB: ["LE", "ME"],
  CDM: ["VOL"],
  RDM: ["VOL"],
  LDM: ["VOL"],
  CM: ["MC"],
  RCM: ["MC"],
  LCM: ["MC"],
  CAM: ["MEI"],
  RAM: ["MEI"],
  LAM: ["MEI"],
  RM: ["MD"],
  LM: ["ME"],
  RW: ["PD"],
  LW: ["PE"],
  CF: ["SA", "CA"],
  RF: ["SA"],
  LF: ["SA"],
  ST: ["CA"],
  LS: ["CA"],
  RS: ["CA"],
};

const normalizeString = (str) =>
  str
    ? String(str)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim()
    : "";

// Parser RFC-4180 para linha CSV com aspas duplicadas ("")
function parseCSVLine(text, sep = ",") {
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

function buildColumnIndex(headers) {
  const col = {};
  headers.forEach((h, i) => {
    col[String(h || "").toLowerCase().trim()] = i;
  });

  const getCol = (...names) => {
    for (const n of names) {
      const k = n.toLowerCase();
      if (col[k] !== undefined) return col[k];
    }
    return -1;
  };

  return {
    raw: col,
    idxClub: getCol("club_name", "club", "team_name", "team"),
    idxName: getCol("short_name", "name", "player_name", "known_as", "long_name"),
    idxPos: getCol("player_positions", "positions", "position", "best_position"),
    idxAltPos: getCol(
      "alternative positions",
      "alternative_positions",
      "alt_positions",
      "secondary_position",
      "secondary_positions",
    ),
    idxNum: getCol("club_jersey_number", "jersey_number", "kit_number", "number"),
    idxAge: getCol("age"),
    idxFoot: getCol("preferred_foot", "preferred foot", "foot"),
    idxWeakFoot: getCol("weak_foot", "weak foot", "weakfoot"),
    idxNat: getCol("nationality_name", "nationality", "nation"),
    idxGender: getCol("gender", "sex"),
    idxLeague: getCol("league_name", "league"),
    idxOvr: getCol("ovr", "overall"),

    idxPac: getCol("pace", "pac"),
    idxSho: getCol("shooting", "sho"),
    idxPas: getCol("passing", "pas"),
    idxDri: getCol("dribbling", "dri"),
    idxDef: getCol("defending", "def"),
    idxPhy: getCol("physic", "phy"),
    idxSta: getCol("power_stamina", "stamina", "stm"),

    idxAcc: getCol("acceleration"),
    idxSpr: getCol("sprint speed", "sprint_speed", "movement_sprint_speed"),
    idxPosit: getCol("positioning", "mentality_positioning", "att_position"),
    idxFinish: getCol("finishing", "attacking_finishing"),
    idxShotP: getCol("shot power", "shot_power", "power_shot_power"),
    idxLongS: getCol("long shots", "long_shots", "power_long_shots"),
    idxVolleys: getCol("volleys", "attacking_volleys"),
    idxPenalties: getCol("penalties", "mentality_penalties"),
    idxVision: getCol("vision", "mentality_vision"),
    idxCrossing: getCol("crossing", "attacking_crossing"),
    idxFKAcc: getCol("free kick accuracy", "free_kick_accuracy", "skill_fk_accuracy", "fk_acc"),
    idxShortP: getCol("short passing", "short_passing", "attacking_short_passing"),
    idxLongP: getCol("long passing", "long_passing", "skill_long_passing"),
    idxCurve: getCol("curve", "skill_curve"),
    idxDribblingDet: getCol("skill_dribbling", "dribbling"),
    idxAgi: getCol("agility", "movement_agility"),
    idxBal: getCol("balance", "movement_balance"),
    idxRea: getCol("reactions", "movement_reactions"),
    idxBallC: getCol("ball control", "ball_control", "skill_ball_control"),
    idxComp: getCol("composure", "mentality_composure"),
    idxInt: getCol("interceptions", "mentality_interceptions"),
    idxHead: getCol("heading accuracy", "heading_accuracy", "attacking_heading_accuracy", "heading_acc"),
    idxDefAw: getCol("def awareness", "def_awareness", "defending_marking_awareness", "def_aware"),
    idxStandT: getCol("standing tackle", "standing_tackle", "defending_standing_tackle", "stand_tackle"),
    idxSlideT: getCol("sliding tackle", "sliding_tackle", "defending_sliding_tackle", "slide_tackle"),
    idxJump: getCol("jumping", "power_jumping"),
    idxStr: getCol("strength", "power_strength"),
    idxAgg: getCol("aggression", "mentality_aggression"),
    idxPlayStyle: getCol("play style", "play_style", "playstyles", "player_traits"),

    idxDiv: getCol("goalkeeping_diving", "gk diving", "gk_diving", "gk_div"),
    idxHan: getCol("goalkeeping_handling", "gk handling", "gk_handling", "gk_han"),
    idxKic: getCol("goalkeeping_kicking", "gk kicking", "gk_kicking", "gk_kic"),
    idxRef: getCol("goalkeeping_reflexes", "gk reflexes", "gk_reflexes", "gk_ref"),
    idxSpd: getCol("goalkeeping_speed", "gk speed", "gk_speed", "gk_spd"),
    idxPosGk: getCol("goalkeeping_positioning", "gk positioning", "gk_positioning", "gk_pos"),
  };
}

const parseNum = (val, def = 50) => {
  if (val === null || val === undefined || val === "") return def;
  const n = parseInt(val, 10);
  return Number.isNaN(n) ? def : n;
};

const clampStat = (val, def = 50) => {
  const n = parseNum(val, def);
  return Math.max(10, Math.min(99, n));
};

function calculateMarketValue(rating, age = 25) {
  const r = Math.max(1, parseFloat(rating) || 50);
  const base = Math.pow(r / 55, 6.5) * 1000000;
  let ageFactor = 1;
  const parsedAge = parseInt(age, 10) || 25;
  if (parsedAge <= 21) ageFactor = 1.6;
  else if (parsedAge <= 25) ageFactor = 1.3;
  else if (parsedAge >= 32) ageFactor = Math.max(0.1, 1 - (parsedAge - 32) * 0.15);
  return Math.round(base * ageFactor);
}

function isFemaleRow(row, cols) {
  const gender = cols.idxGender !== -1 ? normalizeString(row[cols.idxGender]) : "";
  if (gender === "f" || gender === "female" || gender === "fem" || gender === "women") {
    return true;
  }
  const leagueNorm = cols.idxLeague !== -1 ? normalizeString(row[cols.idxLeague]) : "";
  return FEM_LEAGUES.some((fem) => leagueNorm.includes(normalizeString(fem)));
}

function extractAptitudes(rawPrimary, rawAlt) {
  const aptitudes = [];
  const pushTokens = (raw) => {
    if (!raw) return;
    String(raw)
      .replace(/"/g, "")
      .split(",")
      .forEach((pos) => {
        const mapped = posMap[pos.trim().toUpperCase()];
        if (mapped) {
          mapped.forEach((m) => {
            if (!aptitudes.includes(m)) aptitudes.push(m);
          });
        }
      });
  };
  pushTokens(rawPrimary);
  pushTokens(rawAlt);
  if (aptitudes.length === 0) aptitudes.push("CA");
  return aptitudes;
}

function convertRowsToTeamData(realTeamName, elencoBruto, cols) {
  const preSorted = [...elencoBruto].sort((a, b) => {
    const ovrA = cols.idxOvr !== -1 ? parseNum(a[cols.idxOvr], 75) : 75;
    const ovrB = cols.idxOvr !== -1 ? parseNum(b[cols.idxOvr], 75) : 75;
    return ovrB - ovrA;
  });

  const assignedNumbers = new Set();
  const mapped = preSorted.map((p, index) => {
    const rawPrimary = cols.idxPos !== -1 ? p[cols.idxPos] : "ST";
    const rawAlt = cols.idxAltPos !== -1 ? p[cols.idxAltPos] : "";
    const aptitudes = extractAptitudes(rawPrimary, rawAlt);
    const isGK = aptitudes.includes("GOL");
    const ovr = clampStat(cols.idxOvr !== -1 ? p[cols.idxOvr] : 75, 75);
    const age = cols.idxAge !== -1 ? parseNum(p[cols.idxAge], 25) : 25;

    let number = cols.idxNum !== -1 ? parseNum(p[cols.idxNum], 0) : 0;
    if (number <= 0 || assignedNumbers.has(number)) {
      const mainPos = aptitudes[0];
      const defaults = {
        GOL: [1, 12, 22],
        LD: [2, 13, 24],
        LE: [3, 16, 26],
        ZE: [4, 14, 25],
        ZD: [5, 15, 33],
        VOL: [5, 21, 23],
        MC: [8, 18, 20],
        MEI: [10, 23, 30],
        ME: [11, 19, 27],
        MD: [11, 19, 28],
        PE: [7, 17, 29],
        PD: [17, 31, 32],
        CA: [9, 10, 19, 20],
      };
      const possible = defaults[mainPos] || [index + 1];
      number = possible.find((n) => !assignedNumbers.has(n)) || index + 1;
      while (assignedNumbers.has(number)) number++;
    }
    assignedNumbers.add(number);

    const playstylesRaw = cols.idxPlayStyle !== -1 ? p[cols.idxPlayStyle] : "";
    const playstyles = playstylesRaw
      ? String(playstylesRaw)
          .replace(/"/g, "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : isGK
        ? ["Goleiro Defensivo"]
        : ["Meia Versátil"];

    const alc = clampStat(cols.idxDiv !== -1 ? p[cols.idxDiv] : ovr, ovr);
    const seg = clampStat(cols.idxHan !== -1 ? p[cols.idxHan] : ovr, ovr);
    const ref = clampStat(cols.idxRef !== -1 ? p[cols.idxRef] : ovr, ovr);
    const posGk = clampStat(cols.idxPosGk !== -1 ? p[cols.idxPosGk] : ovr, ovr);
    const esp = clampStat(Math.round((ref + alc) / 2), ovr);
    const gkVel = clampStat(
      cols.idxSpd !== -1 ? p[cols.idxSpd] : cols.idxSpr !== -1 ? p[cols.idxSpr] : 40,
      40,
    );

    const footRaw = cols.idxFoot !== -1 ? String(p[cols.idxFoot] || "") : "Right";
    const weakFoot = cols.idxWeakFoot !== -1 ? parseNum(p[cols.idxWeakFoot], 0) : 0;
    const foot =
      weakFoot >= 5
        ? "Ambidestro"
        : footRaw.toLowerCase().includes("left")
          ? "Canhoto"
          : "Destro";

    if (aptitudes[0] === "ZE" && aptitudes.includes("ZD") && foot === "Destro") {
      aptitudes.splice(0, aptitudes.length, "ZD", "ZE", ...aptitudes.filter((a) => a !== "ZE" && a !== "ZD"));
    } else if (aptitudes[0] === "ZD" && aptitudes.includes("ZE") && (foot === "Canhoto" || foot === "Ambidestro")) {
      aptitudes.splice(0, aptitudes.length, "ZE", "ZD", ...aptitudes.filter((a) => a !== "ZE" && a !== "ZD"));
    }

    return {
      id: index + 1,
      number,
      name: String(p[cols.idxName] || `Jogador ${index + 1}`).replace(/"/g, "").trim(),
      ovr,
      rating: ovr,
      marketValue: calculateMarketValue(ovr, age),
      status: "reserva",
      aptitude: aptitudes,
      age,
      foot,
      captain: false,
      nationality: cols.idxNat !== -1 && p[cols.idxNat] ? p[cols.idxNat] : "INT",
      playstyles,
      stats: isGK
        ? {
            alc,
            seg,
            esp,
            ref,
            pos: posGk,
            vel: gkVel,
            sta: clampStat(cols.idxSta !== -1 ? p[cols.idxSta] : 50, 50),
          }
        : {
            vel: clampStat(cols.idxPac !== -1 ? p[cols.idxPac] : ovr, ovr),
            fin: clampStat(cols.idxSho !== -1 ? p[cols.idxSho] : ovr, ovr),
            pas: clampStat(cols.idxPas !== -1 ? p[cols.idxPas] : ovr, ovr),
            dri: clampStat(cols.idxDri !== -1 ? p[cols.idxDri] : ovr, ovr),
            def: clampStat(cols.idxDef !== -1 ? p[cols.idxDef] : ovr, ovr),
            fis: clampStat(cols.idxPhy !== -1 ? p[cols.idxPhy] : ovr, ovr),
            sta: clampStat(cols.idxSta !== -1 ? p[cols.idxSta] : 75, 75),
          },
      detailedStats: {
        acceleration: clampStat(cols.idxAcc !== -1 ? p[cols.idxAcc] : ovr, ovr),
        sprintSpeed: clampStat(cols.idxSpr !== -1 ? p[cols.idxSpr] : ovr, ovr),
        positioning: clampStat(cols.idxPosit !== -1 ? p[cols.idxPosit] : ovr, ovr),
        finishing: clampStat(cols.idxFinish !== -1 ? p[cols.idxFinish] : ovr, ovr),
        shotPower: clampStat(cols.idxShotP !== -1 ? p[cols.idxShotP] : ovr, ovr),
        longShots: clampStat(cols.idxLongS !== -1 ? p[cols.idxLongS] : ovr, ovr),
        volleys: clampStat(cols.idxVolleys !== -1 ? p[cols.idxVolleys] : ovr, ovr),
        penalties: clampStat(cols.idxPenalties !== -1 ? p[cols.idxPenalties] : ovr, ovr),
        vision: clampStat(cols.idxVision !== -1 ? p[cols.idxVision] : ovr, ovr),
        crossing: clampStat(cols.idxCrossing !== -1 ? p[cols.idxCrossing] : ovr, ovr),
        freeKickAccuracy: clampStat(cols.idxFKAcc !== -1 ? p[cols.idxFKAcc] : ovr, ovr),
        shortPassing: clampStat(cols.idxShortP !== -1 ? p[cols.idxShortP] : ovr, ovr),
        longPassing: clampStat(cols.idxLongP !== -1 ? p[cols.idxLongP] : ovr, ovr),
        curve: clampStat(cols.idxCurve !== -1 ? p[cols.idxCurve] : ovr, ovr),
        dribbling: clampStat(cols.idxDribblingDet !== -1 ? p[cols.idxDribblingDet] : ovr, ovr),
        agility: clampStat(cols.idxAgi !== -1 ? p[cols.idxAgi] : ovr, ovr),
        balance: clampStat(cols.idxBal !== -1 ? p[cols.idxBal] : ovr, ovr),
        reactions: clampStat(cols.idxRea !== -1 ? p[cols.idxRea] : ovr, ovr),
        ballControl: clampStat(cols.idxBallC !== -1 ? p[cols.idxBallC] : ovr, ovr),
        composure: clampStat(cols.idxComp !== -1 ? p[cols.idxComp] : ovr, ovr),
        interceptions: clampStat(cols.idxInt !== -1 ? p[cols.idxInt] : ovr, ovr),
        headingAccuracy: clampStat(cols.idxHead !== -1 ? p[cols.idxHead] : ovr, ovr),
        defAwareness: clampStat(cols.idxDefAw !== -1 ? p[cols.idxDefAw] : ovr, ovr),
        standingTackle: clampStat(cols.idxStandT !== -1 ? p[cols.idxStandT] : ovr, ovr),
        slidingTackle: clampStat(cols.idxSlideT !== -1 ? p[cols.idxSlideT] : ovr, ovr),
        jumping: clampStat(cols.idxJump !== -1 ? p[cols.idxJump] : ovr, ovr),
        strength: clampStat(cols.idxStr !== -1 ? p[cols.idxStr] : ovr, ovr),
        aggression: clampStat(cols.idxAgg !== -1 ? p[cols.idxAgg] : ovr, ovr),
        stamina: clampStat(cols.idxSta !== -1 ? p[cols.idxSta] : 75, 75),
      },
    };
  });

  // Selecionar 11 titulares (melhor GK + 10 melhores de linha)
  const bestGk = mapped.find((p) => p.aptitude[0] === "GOL");
  const starterIds = new Set();
  if (bestGk) starterIds.add(bestGk.id);
  for (const p of mapped) {
    if (starterIds.size >= 11) break;
    if (!starterIds.has(p.id) && p.aptitude[0] !== "GOL") {
      starterIds.add(p.id);
    }
  }
  for (const p of mapped) {
    if (starterIds.size >= 11) break;
    starterIds.add(p.id);
  }

  let captainSet = false;
  mapped.forEach((p) => {
    if (starterIds.has(p.id)) {
      p.status = "titular";
      if (!captainSet) {
        p.captain = true;
        captainSet = true;
      }
    }
  });

  const titulares = mapped.filter((p) => p.status === "titular");
  const teamOvr =
    titulares.length > 0
      ? Math.round(titulares.reduce((acc, p) => acc + p.ovr, 0) / titulares.length)
      : 75;
  const leagueName =
    cols.idxLeague !== -1 && preSorted[0]?.[cols.idxLeague]
      ? preSorted[0][cols.idxLeague]
      : "Amistoso";

  return {
    teamOvr,
    leagueName,
    teamJson: {
      matchInfo: {
        home: realTeamName,
        away: "Adversário",
        tournament: leagueName,
        group: "",
      },
      squad: mapped,
    },
  };
}

function buildUniqueSlug(realTeamName, usedSlugs) {
  const base = realTeamName.toLowerCase().replace(/[^a-z0-9]/g, "") || "team";
  if (!usedSlugs.has(base) || usedSlugs.get(base) === realTeamName) {
    usedSlugs.set(base, realTeamName);
    return `${base}.json`;
  }
  let suffix = 2;
  while (
    usedSlugs.has(`${base}_${suffix}`) &&
    usedSlugs.get(`${base}_${suffix}`) !== realTeamName
  ) {
    suffix++;
  }
  const key = `${base}_${suffix}`;
  usedSlugs.set(key, realTeamName);
  return `${key}.json`;
}

function generateFromCsv({
  teamQuery = "TODOS",
  csvPath = path.join(__dirname, "../all_players.csv"),
  outDir = path.join(__dirname, "../data/teams"),
  listPath = path.join(__dirname, "../data/teamsList.json"),
  cleanOrphans = false,
  dryRun = false,
} = {}) {
  if (!fs.existsSync(csvPath)) {
    throw new Error(`Arquivo CSV não encontrado: ${csvPath}`);
  }

  const rawText = fs
    .readFileSync(csvPath, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n");
  const lines = rawText.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error("O arquivo CSV parece estar vazio ou mal formatado.");
  }

  const firstLine = lines[0];
  const separator = firstLine.includes(";")
    ? ";"
    : firstLine.includes("\t")
      ? "\t"
      : ",";

  const headers = parseCSVLine(firstLine, separator);
  const cols = buildColumnIndex(headers);
  if (cols.idxClub === -1 || cols.idxName === -1) {
    throw new Error(
      `Não foi possível identificar as colunas de Clube ou Nome. Colunas: ${Object.keys(cols.raw).slice(0, 15).join(", ")}`,
    );
  }

  const teamNameInput = normalizeString(teamQuery);
  const isAll = teamNameInput === "todos" || teamNameInput === "all";
  const equipes = {};

  for (let i = 1; i < lines.length; i++) {
    const row = parseCSVLine(lines[i], separator);
    let club = row[cols.idxClub];
    if (!club) continue;

    if (isFemaleRow(row, cols) && !club.endsWith("(Fem)")) {
      club += " (Fem)";
    }

    if (isAll || normalizeString(club).includes(teamNameInput)) {
      if (!equipes[club]) equipes[club] = [];
      equipes[club].push(row);
    }
  }

  const timesEncontrados = Object.keys(equipes);
  if (timesEncontrados.length === 0) {
    const sampleTeams = new Set();
    for (let i = 1; i < Math.min(1000, lines.length); i++) {
      const row = parseCSVLine(lines[i], separator);
      if (row[cols.idxClub]) sampleTeams.add(row[cols.idxClub]);
    }
    throw new Error(
      `Nenhum jogador encontrado para "${teamQuery}". Exemplos no CSV: ${Array.from(sampleTeams).slice(0, 10).join(", ")}`,
    );
  }

  let existingList = [];
  if (!isAll && fs.existsSync(listPath)) {
    try {
      existingList = JSON.parse(fs.readFileSync(listPath, "utf8"));
      if (!Array.isArray(existingList)) existingList = [];
    } catch {
      existingList = [];
    }
  }

  const usedSlugs = new Map();
  existingList.forEach((entry) => {
    if (entry?.file && entry?.name) {
      usedSlugs.set(entry.file.replace(/\.json$/i, ""), entry.name);
    }
  });

  if (!dryRun && !fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const generatedEntries = [];
  for (const realTeamName of timesEncontrados) {
    const { teamOvr, leagueName, teamJson } = convertRowsToTeamData(
      realTeamName,
      equipes[realTeamName],
      cols,
    );
    const existingEntry = existingList.find(
      (e) => normalizeString(e.name) === normalizeString(realTeamName),
    );
    const fileName = existingEntry?.file || buildUniqueSlug(realTeamName, usedSlugs);

    if (!dryRun) {
      fs.writeFileSync(
        path.join(outDir, fileName),
        JSON.stringify(teamJson, null, 2),
      );
    }

    generatedEntries.push({
      name: realTeamName,
      file: fileName,
      league: leagueName,
      ovr: teamOvr,
      playerCount: teamJson.squad.length,
    });
  }

  let finalTeamsList;
  if (isAll) {
    finalTeamsList = generatedEntries.map(({ name, file, league, ovr }) => ({
      name,
      file,
      league,
      ovr,
    }));
  } else {
    const byKey = new Map();
    existingList.forEach((item) => {
      if (item?.file) byKey.set(item.file, item);
    });
    generatedEntries.forEach(({ name, file, league, ovr }) => {
      byKey.set(file, { name, file, league, ovr });
    });
    finalTeamsList = Array.from(byKey.values());
  }

  finalTeamsList.sort((a, b) => a.name.localeCompare(b.name));

  const orphansRemoved = [];
  if (isAll && cleanOrphans && fs.existsSync(outDir)) {
    const validFiles = new Set(finalTeamsList.map((e) => e.file));
    for (const file of fs.readdirSync(outDir)) {
      if (file.endsWith(".json") && !validFiles.has(file)) {
        orphansRemoved.push(file);
        if (!dryRun) {
          fs.unlinkSync(path.join(outDir, file));
        }
      }
    }
  }

  if (!dryRun) {
    const listDir = path.dirname(listPath);
    if (!fs.existsSync(listDir)) fs.mkdirSync(listDir, { recursive: true });
    fs.writeFileSync(listPath, JSON.stringify(finalTeamsList, null, 2));
  }

  return {
    teamsGenerated: generatedEntries.length,
    totalTeamsInList: finalTeamsList.length,
    entries: generatedEntries,
    orphansRemoved,
    dryRun,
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

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  const teamArg = opts.team || opts.positional[0];
  if (!teamArg) {
    console.log("❌ ERRO: Informe o nome do time ou TODOS.");
    console.log('Exemplo: node build_tools/gerador.js "Real Madrid"');
    console.log('Exemplo EA FC 26: node build_tools/gerador.js TODOS --csv ./eafc26.csv');
    process.exit(1);
  }

  const csvPath = opts.csv
    ? path.resolve(opts.csv)
    : path.join(__dirname, "../all_players.csv");
  const outDir = opts.out
    ? path.resolve(opts.out)
    : path.join(__dirname, "../data/teams");
  const listPath = opts.list
    ? path.resolve(opts.list)
    : path.join(__dirname, "../data/teamsList.json");

  console.log(`⏳ Escaneando "${csvPath}" para "${teamArg}"...`);
  try {
    const res = generateFromCsv({
      teamQuery: teamArg,
      csvPath,
      outDir,
      listPath,
      cleanOrphans: Boolean(opts["clean-orphans"]),
      dryRun: Boolean(opts["dry-run"]),
    });
    const orphansMsg =
      res.orphansRemoved.length > 0
        ? ` | ${res.orphansRemoved.length} órfãos removidos`
        : "";
    console.log(
      `✅ ${res.teamsGenerated} times processados (${res.totalTeamsInList} no teamsList.json${orphansMsg}).${res.dryRun ? " [DRY-RUN]" : ""}`,
    );
  } catch (err) {
    console.error("❌ ERRO:", err.message);
    process.exit(1);
  }
}

module.exports = {
  normalizeString,
  parseCSVLine,
  buildColumnIndex,
  convertRowsToTeamData,
  generateFromCsv,
  posMap,
  calculateMarketValue,
};
