import { careerRNG } from "../core/rng.js";
import { Storage } from "../core/appStorage.js";
import {
  resolveNation,
  getNationByCode,
  getAllNations,
} from "./nationsData.js";
import { drawInjury } from "../core/injuries.js";
import { dutyRest, matchDayEnergy, scheduleRecovery } from "../core/energy.js";
import { isFemaleLeague } from "../core/leagueCatalog.js";
import { smartAssignToSlots } from "../simulation/simTactics.js";
import { synthesizeOpponentSquad } from "../match/matchEngine.js";
import { isGoalkeeper, normalizeStr, getEffectiveOvr } from "../core/appUtils.js";
import { syncPlayerOvrFromForm } from "../core/appCore.js";

const EA_TO_POS = {
  GK: "GOL",
  CB: "ZE",
  LB: "LE",
  LWB: "LE",
  RB: "LD",
  RWB: "LD",
  CDM: "VOL",
  CM: "MC",
  CAM: "MEI",
  LM: "ME",
  RM: "MD",
  LW: "PE",
  RW: "PD",
  CF: "SA",
  ST: "CA",
};

function parseCsvLine(line, sep = ",") {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function buildCsvColResolver(headers) {
  const map = new Map();
  headers.forEach((h, i) => {
    const key = String(h || "").trim().toLowerCase();
    if (key && !map.has(key)) map.set(key, i);
  });
  return (...names) => {
    for (const name of names) {
      const idx = map.get(String(name).toLowerCase());
      if (idx !== undefined) return idx;
    }
    return -1;
  };
}

let _poolPromise = null;
let _parsedPlayersByGender = { male: null, female: null };

export async function loadGlobalPlayerPool(isFemale = false) {
  const genderKey = isFemale ? "female" : "male";
  if (_parsedPlayersByGender[genderKey]) return _parsedPlayersByGender[genderKey];

  if (!_poolPromise) {
    _poolPromise = (async () => {
      try {
        if (typeof fetch !== "function") return null;
        const res = await fetch("./all_players.csv", { cache: "no-store" });
        if (!res.ok) return null;
        return await res.text();
      } catch (_e) {
        return null;
      }
    })();
  }

  const csvText = await _poolPromise;
  if (!csvText) {
    _parsedPlayersByGender[genderKey] = [];
    return [];
  }

  const lines = String(csvText)
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    _parsedPlayersByGender[genderKey] = [];
    return [];
  }

  const firstLine = lines[0];
  const sep = firstLine.includes(";") ? ";" : firstLine.includes("\t") ? "\t" : ",";
  const headers = parseCsvLine(firstLine, sep);
  const col = buildCsvColResolver(headers);
  const idxName = col("Name", "short_name", "player_name", "known_as", "long_name");
  const idxOvr = col("OVR", "overall");
  const idxPos = col("Position", "player_positions", "positions", "best_position");
  const idxAlt = col("Alternative positions", "alternative_positions", "alt_positions", "secondary_position", "secondary_positions");
  const idxAge = col("Age");
  const idxNation = col("Nation", "nationality_name", "nationality");
  const idxLeague = col("League", "league_name");
  const idxTeam = col("Team", "club_name", "club", "team_name");
  const idxFoot = col("Preferred foot", "preferred_foot", "foot");
  const idxGender = col("Gender", "sex");
  const idxPac = col("PAC", "pace");
  const idxSho = col("SHO", "shooting");
  const idxPas = col("PAS", "passing");
  const idxDri = col("DRI", "dribbling");
  const idxDef = col("DEF", "defending");
  const idxPhy = col("PHY", "physic");
  const idxSta = col("Stamina", "power_stamina", "stm");
  const idxGkDiv = col("GK Diving", "goalkeeping_diving", "gk_diving", "gk_div");
  const idxGkHan = col("GK Handling", "goalkeeping_handling", "gk_handling", "gk_han");
  const idxGkPos = col("GK Positioning", "goalkeeping_positioning", "gk_positioning", "gk_pos");
  const idxGkRef = col("GK Reflexes", "goalkeeping_reflexes", "gk_reflexes", "gk_ref");
  const idxWeakFoot = col("Weak foot", "weak_foot", "weakfoot");
  const idxSkillMoves = col("Skill moves", "skill_moves", "skillmoves");
  const idxPlayStyle = col("play style", "play_style", "playstyles");
  const idxDet = {
    acceleration: col("Acceleration", "acceleration"),
    sprintSpeed: col("Sprint Speed", "sprint_speed"),
    positioning: col("Positioning", "positioning"),
    finishing: col("Finishing", "finishing"),
    shotPower: col("Shot Power", "shot_power"),
    longShots: col("Long Shots", "long_shots"),
    volleys: col("Volleys", "volleys"),
    penalties: col("Penalties", "penalties"),
    vision: col("Vision", "vision"),
    crossing: col("Crossing", "crossing"),
    freeKickAccuracy: col("Free Kick Accuracy", "free_kick_accuracy", "fk_acc"),
    shortPassing: col("Short Passing", "short_passing"),
    longPassing: col("Long Passing", "long_passing"),
    curve: col("Curve", "curve"),
    dribbling: col("Dribbling", "dribbling"),
    agility: col("Agility", "agility"),
    balance: col("Balance", "balance"),
    reactions: col("Reactions", "reactions"),
    ballControl: col("Ball Control", "ball_control"),
    composure: col("Composure", "composure"),
    interceptions: col("Interceptions", "interceptions"),
    headingAccuracy: col("Heading Accuracy", "heading_accuracy", "heading_acc"),
    defAwareness: col("Def Awareness", "def_awareness", "def_aware"),
    standingTackle: col("Standing Tackle", "standing_tackle", "stand_tackle"),
    slidingTackle: col("Sliding Tackle", "sliding_tackle", "slide_tackle"),
    jumping: col("Jumping", "jumping"),
    stamina: col("Stamina", "power_stamina", "stamina"),
    strength: col("Strength", "strength"),
    aggression: col("Aggression", "aggression"),
  };

  const readCol = (cols, idx) => (idx !== -1 && cols[idx] !== undefined ? cols[idx] : "");
  const maleList = [];
  const femaleList = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = parseCsvLine(line, sep);
    const nationRaw = readCol(cols, idxNation);
    const nationObj = resolveNation(nationRaw);
    if (!nationObj) continue;

    const leagueName = readCol(cols, idxLeague);
    const genderNorm = String(readCol(cols, idxGender)).trim().toLowerCase();
    const female =
      isFemaleLeague(leagueName) ||
      ["f", "female", "fem", "women"].includes(genderNorm);
    const ovr = parseInt(readCol(cols, idxOvr), 10) || 70;
    const rawPosTokens = String(readCol(cols, idxPos))
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const mainPos = EA_TO_POS[rawPosTokens[0]] || "MC";
    const altTokens = [
      ...rawPosTokens.slice(1),
      ...String(readCol(cols, idxAlt))
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean),
    ];
    const altApts = altTokens.map((t) => EA_TO_POS[t]).filter(Boolean);
    const aptitude = [mainPos, ...altApts.filter((a) => a !== mainPos)];
    const isGk = mainPos === "GOL";
    const stats = isGk
      ? {
          alc: parseInt(readCol(cols, idxGkDiv), 10) || ovr,
          seg: parseInt(readCol(cols, idxGkHan), 10) || ovr,
          esp: parseInt(readCol(cols, idxGkRef), 10) || ovr,
          ref: parseInt(readCol(cols, idxGkRef), 10) || ovr,
          pos: parseInt(readCol(cols, idxGkPos), 10) || ovr,
          vel: parseInt(readCol(cols, idxPac), 10) || 50,
          sta: parseInt(readCol(cols, idxSta), 10) || 75,
        }
      : {
          vel: parseInt(readCol(cols, idxPac), 10) || ovr,
          fin: parseInt(readCol(cols, idxSho), 10) || ovr,
          pas: parseInt(readCol(cols, idxPas), 10) || ovr,
          dri: parseInt(readCol(cols, idxDri), 10) || ovr,
          def: parseInt(readCol(cols, idxDef), 10) || ovr,
          fis: parseInt(readCol(cols, idxPhy), 10) || ovr,
          sta: parseInt(readCol(cols, idxSta), 10) || 78,
        };

    const name = readCol(cols, idxName) || "Atleta";
    const footRaw = String(readCol(cols, idxFoot)).trim().toLowerCase();
    const weakFoot = parseInt(readCol(cols, idxWeakFoot), 10) || 0;
    const skillMoves = parseInt(readCol(cols, idxSkillMoves), 10) || 0;
    const playStyleRaw = String(readCol(cols, idxPlayStyle) || "").trim();
    const playstyles = playStyleRaw
      ? playStyleRaw.split(",").map((s) => s.trim()).filter(Boolean)
      : [];
    const detailedStats = {};
    for (const [key, idx] of Object.entries(idxDet)) {
      const v = parseInt(readCol(cols, idx), 10);
      if (Number.isFinite(v) && v > 0) detailedStats[key] = v;
    }
    const item = {
      id: `csv_${i}`,
      poolKey: `${nationObj.code}:${normalizeStr(name)}`,
      name,
      ovr,
      baseOvr: ovr,
      rating: ovr,
      age: parseInt(readCol(cols, idxAge), 10) || 25,
      foot: weakFoot >= 5 ? "Ambidestro" : footRaw === "left" || footRaw === "canhoto" ? "Canhoto" : "Destro",
      ...(weakFoot >= 1 && weakFoot <= 5 ? { weakFoot } : {}),
      ...(skillMoves >= 1 && skillMoves <= 5 ? { skillMoves } : {}),
      ...(playstyles.length ? { playstyles } : {}),
      nationality: nationRaw,
      nationCode: nationObj.code,
      clubName: readCol(cols, idxTeam) || "Clube",
      aptitude,
      stats,
      ...(Object.keys(detailedStats).length >= 10 ? { detailedStats } : {}),
      fitness: 100,
      form: 0,
      matchStatus: "normal",
    };

    if (female) femaleList.push(item);
    else maleList.push(item);
  }

  _parsedPlayersByGender.male = maleList;
  _parsedPlayersByGender.female = femaleList;
  return _parsedPlayersByGender[genderKey];
}

export async function buildNationalPool(nationCode, userSquad = [], isFemale = false) {
  const nation = getNationByCode(nationCode);
  if (!nation) return [];

  const [csvPool, coach] = await Promise.all([loadGlobalPlayerPool(isFemale), Storage.getCoachInfo()]);
  const retiredNames = new Set((coach?.retiredPlayers || [])
    .filter((p) => resolveNation(p.nationality)?.code === nation.code)
    .map((p) => normalizeStr(p.name)));
  const nationCsv = csvPool.filter((p) => p.nationCode === nation.code && !retiredNames.has(normalizeStr(p.name)));
  const byName = new Map();

  nationCsv.forEach((p) => {
    const key = normalizeStr(p.name);
    if (!byName.has(key) || (p.ovr || 0) > (byName.get(key).ovr || 0)) {
      byName.set(key, { ...p });
    }
  });

  // Sobrepõe / injeta atletas vivos do elenco do usuário com a nacionalidade da seleção
  (userSquad || []).filter(Boolean).forEach((p) => {
    const natObj = resolveNation(p.nationality);
    if (!natObj || natObj.code !== nation.code) return;
    const key = normalizeStr(p.name);
    const effOvr = getEffectiveOvr(p);
    byName.set(key, {
      ...p,
      poolKey: `${nation.code}:${key}`,
      nationCode: nation.code,
      isClubPlayer: true,
      clubPlayerId: p.id,
      ovr: Math.round(effOvr),
      rating: effOvr,
      currentStamina: p.fitness !== undefined ? p.fitness : 100,
    });
  });

  return [...byName.values()]
    .filter((p) => p.matchStatus !== "injury")
    .sort((a, b) => (getEffectiveOvr(b) || b.ovr || 0) - (getEffectiveOvr(a) || a.ovr || 0));
}

function classifyRoleBucket(p) {
  const pos = p?.aptitude?.[0] || "MC";
  if (isGoalkeeper(p)) return "GK";
  if (["ZE", "ZD", "LE", "LD"].includes(pos)) return "DEF";
  if (["VOL", "MC", "MEI", "ME", "MD"].includes(pos)) return "MID";
  return "ATK";
}

export async function buildNationalSquad23(
  nationCode,
  userSquad = [],
  customCallUpKeys = null,
  isFemale = false,
  formation = "4-3-3",
) {
  const nation = getNationByCode(nationCode);
  const rating = nation?.baseRating || 75;
  let pool = await buildNationalPool(nationCode, userSquad, isFemale);

  // Completa com base sintética caso o país tenha poucos atletas na base
  if (pool.length < 23 || pool.filter((p) => isGoalkeeper(p)).length < 2) {
    const synth = synthesizeOpponentSquad(nation?.name || nationCode, rating).map((sp, idx) => ({
      ...sp,
      id: `nat_synth_${nationCode}_${idx}`,
      poolKey: `${nationCode}:synth_${idx}`,
      nationCode,
      nationality: nation?.name || nationCode,
      clubName: "Liga Local",
    }));
    const existingKeys = new Set(pool.map((p) => p.poolKey));
    synth.forEach((sp) => {
      if (!existingKeys.has(sp.poolKey)) pool.push(sp);
    });
    pool.sort((a, b) => (b.ovr || 0) - (a.ovr || 0));
  }

  let selected = [];
  if (Array.isArray(customCallUpKeys) && customCallUpKeys.length > 0) {
    const keySet = new Set(customCallUpKeys);
    selected = pool.filter((p) => keySet.has(p.poolKey) || keySet.has(String(p.id)));
  }

  if (selected.length < 23) {
    const chosenIds = new Set(selected.map((p) => p.poolKey));
    const quotas = { GK: 3, DEF: 8, MID: 6, ATK: 6 };
    const counts = { GK: 0, DEF: 0, MID: 0, ATK: 0 };
    selected.forEach((p) => {
      counts[classifyRoleBucket(p)]++;
    });

    // Garante cobertura mínima de laterais naturais (LE/LD) no preenchimento automático de DEF
    if (counts.DEF < quotas.DEF && selected.length < 23) {
      const hasPrimary = (p, pos) => p.aptitude?.[0] === pos;
      const hasSecondary = (p, pos) => Array.isArray(p.aptitude) && p.aptitude.includes(pos);
      for (const side of ["LE", "LD"]) {
        let sideCount = selected.filter((p) => hasPrimary(p, side)).length;
        for (const matcher of [hasPrimary, hasSecondary]) {
          for (const p of pool) {
            if (sideCount >= 2 || counts.DEF >= quotas.DEF || selected.length >= 23) break;
            if (chosenIds.has(p.poolKey)) continue;
            if (classifyRoleBucket(p) !== "DEF") continue;
            if (!matcher(p, side)) continue;
            selected.push(p);
            chosenIds.add(p.poolKey);
            counts.DEF++;
            sideCount++;
          }
        }
      }
    }

    for (const bucket of ["GK", "DEF", "MID", "ATK"]) {
      for (const p of pool) {
        if (selected.length >= 23 || counts[bucket] >= quotas[bucket]) break;
        if (chosenIds.has(p.poolKey)) continue;
        if (classifyRoleBucket(p) === bucket) {
          selected.push(p);
          chosenIds.add(p.poolKey);
          counts[bucket]++;
        }
      }
    }

    for (const p of pool) {
      if (selected.length >= 23) break;
      if (!chosenIds.has(p.poolKey)) {
        selected.push(p);
        chosenIds.add(p.poolKey);
      }
    }
  } else {
    selected = selected.slice(0, 23);
  }

  const starters = smartAssignToSlots(selected.slice(0, 23), formation);
  const starterKeys = new Set(starters.map((p) => p.poolKey || p.id));
  const bench = selected.filter((p) => !starterKeys.has(p.poolKey || p.id));
  const avgOvr =
    starters.length > 0
      ? Math.round(
          starters.reduce((s, p) => s + (Number(p.ovr ?? p.rating) || 75), 0) /
            starters.length,
        )
      : rating;

  return {
    nation: nation || { code: nationCode, name: nationCode, iso: "un", confed: "UEFA", baseRating: rating },
    pool,
    squad23: selected,
    starters,
    bench,
    avgOvr,
  };
}

/**
 * Identifica quais jogadores do elenco atual do usuário foram convocados por suas seleções.
 */
export async function detectClubCallUps(
  userSquad = [],
  internationalData = null,
  isFemale = false,
  userNationalTeam = null,
) {
  const fitClub = (userSquad || []).filter(
    (p) => p && p.matchStatus !== "injury" && p.matchStatus !== "red",
  );
  const nationGroups = new Map();
  fitClub.forEach((p) => {
    const nat = resolveNation(p.nationality);
    if (!nat) return;
    if (!nationGroups.has(nat.code)) nationGroups.set(nat.code, { nation: nat, players: [] });
    nationGroups.get(nat.code).players.push(p);
  });

  const callUps = [];
  for (const [code, group] of nationGroups.entries()) {
    const customKeys =
      userNationalTeam && resolveNation(userNationalTeam)?.code === code
        ? internationalData?.userCallUps?.[code] || null
        : null;
    const natSquad = await buildNationalSquad23(
      code,
      userSquad,
      customKeys,
      isFemale,
      (code === resolveNation(userNationalTeam)?.code && internationalData?.userFormation) || "4-3-3",
    );
    const starterClubIds = new Set(
      natSquad.starters.filter((p) => p.isClubPlayer).map((p) => p.clubPlayerId),
    );
    const squad23ClubIds = new Set(
      natSquad.squad23.filter((p) => p.isClubPlayer).map((p) => p.clubPlayerId),
    );
    group.players.forEach((clubPlayer) => {
      if (squad23ClubIds.has(clubPlayer.id)) {
        callUps.push({
          player: clubPlayer,
          nation: group.nation,
          isStarter: starterClubIds.has(clubPlayer.id),
          slotPos: clubPlayer.aptitude?.[0] || "MC",
        });
      }
    });
  }
  return callUps;
}

/** Retorno de um jogador da seleção treinada pelo usuário: só o que aconteceu nas partidas dele. */
function applyPlayedDuty(p, cu, real, steps) {
  const stats = ((p.compStats ||= {}).international ||= { caps: 0, goals: 0, assists: 0, sumRatings: 0 });
  let rating = null;
  if (real) {
    scheduleRecovery(p, real.fitness, dutyRest(real, steps));
    rating = Math.round((real.sumRatings / real.games) * 10) / 10;
    stats.caps += real.games;
    stats.goals += real.goals;
    stats.assists = (stats.assists || 0) + real.assists;
    stats.sumRatings += real.sumRatings;
    // Mesma régua de forma do retorno sorteado.
    let form = Number(p.form) || 0;
    if (rating >= 7.8 || real.goals > 0) form = Math.min(2, form + 1);
    else if (rating <= 5.6) form = Math.max(-2, form - 1);
    p.form = form;
    syncPlayerOvrFromForm(p);
    if (real.injuredOn) {
      p.matchStatus = "injury";
      p.injuryGames = 1 + careerRNG("injury", real.injuredOn, p.id).int(0, 2);
      p.injury = drawInjury(real.injuredOn, p.id);
    }
  } else {
    // Não entrou em campo: só o desgaste de viagem e treinos do retorno sorteado.
    const start = Number.isFinite(Number(p.fitness)) ? Number(p.fitness) : 100;
    const bonus = ((Number(p.stats?.sta) || 75) - 70) * 0.15;
    p.fitness = Math.max(58, Math.min(98, Math.round(Math.max(start, 95) - 4 + bonus)));
  }
  return {
    id: p.id,
    name: p.name,
    nationCode: cu.nation.code,
    nationName: cu.nation.name,
    isStarter: cu.isStarter,
    gamesPlayed: real?.games || 0,
    goals: real?.goals || 0,
    rating,
    fitnessAfter: matchDayEnergy(p),
    injured: Boolean(real?.injuredOn),
  };
}

/**
 * Aplica retorno real da Data FIFA sobre o elenco do clube:
 * - Quem NÃO foi convocado recupera energia para 100% e desconta suspensão/lesão.
 * - Quem FOI convocado volta com fadiga proporcional aos minutos/jogos na seleção,
 *   forma ajustada, caps/gols internacionais e pequeno risco real de lesão.
 * - Na seleção treinada pelo usuário (duty), nada é sorteado: valem os jogos,
 *   gols, notas, energia e lesões das partidas que ele comandou, com a mesma
 *   recuperação e a mesma duração de lesão do clube.
 */
export function applyInternationalDutyToClubSquad(
  userSquad = [],
  callUps = [],
  { isTournament = false, rngKey = "", duty = null, steps = 0 } = {},
) {
  const callUpMap = new Map(callUps.map((c) => [c.player.id, c]));
  const returnReport = [];

  (userSquad || []).forEach((p) => {
    if (!p) return;
    const real = duty?.players?.[p.id] || null;
    const listed = callUpMap.get(p.id);
    // Suspenso no clube não entra na lista, mas pode ter jogado pela seleção.
    const cu = listed || (real ? { player: p, nation: getNationByCode(duty.code), isStarter: false } : null);

    if (!listed) {
      p.fitness = 100;
      if (p.matchStatus === "injury" || p.matchStatus === "red") {
        const key = p.matchStatus === "red" ? "suspensionGames" : "injuryGames";
        const left = (p[key] ?? 1) - 1;
        if (left <= 0) {
          p.matchStatus = "normal";
          delete p[key];
          if (key === "injuryGames") delete p.injury;
        } else {
          p[key] = left;
        }
      }
      if (!real) return;
    }

    if (duty && cu.nation.code === duty.code) {
      returnReport.push(applyPlayedDuty(p, cu, real, steps));
      return;
    }

    // Jogador convocado realmente atuou ou viajou pela seleção
    // (sorteios com a semente da carreira: Data FIFA + jogador).
    const dutyRng = careerRNG("intl-duty", rngKey, p.id);
    const gamesPlayed = cu.isStarter
      ? isTournament
        ? 3 + (dutyRng.next() < 0.45 ? 1 : 0)
        : 2
      : isTournament
        ? dutyRng.next() < 0.7 ? 1 : 0
        : dutyRng.next() < 0.55 ? 1 : 0;

    const staBonus = ((Number(p.stats?.sta) || 75) - 70) * 0.15;
    let drain = 4; // viagem/treinos mesmo sem entrar
    if (gamesPlayed >= 3) drain = 22 + Math.floor(dutyRng.next() * 12);
    else if (gamesPlayed === 2) drain = 15 + Math.floor(dutyRng.next() * 11);
    else if (gamesPlayed === 1) drain = 8 + Math.floor(dutyRng.next() * 8);

    const startFit = Number.isFinite(Number(p.fitness)) ? Number(p.fitness) : 100;
    const targetFit = Math.max(58, Math.min(98, Math.round(Math.max(startFit, 95) - drain + staBonus)));
    p.fitness = targetFit;

    const intlRating =
      gamesPlayed > 0
        ? Math.round((6.0 + (dutyRng.next() * 2.4 - 0.6)) * 10) / 10
        : null;

    let goalsScored = 0;
    if (gamesPlayed > 0 && !isGoalkeeper(p)) {
      const atkScore = p.stats?.fin || p.stats?.sho || 65;
      const goalProb = (atkScore / 100) * 0.25 * gamesPlayed;
      if (dutyRng.next() < goalProb) goalsScored = 1 + (dutyRng.next() < 0.2 ? 1 : 0);
    }

    if (!p.compStats) p.compStats = {};
    if (!p.compStats.international) {
      p.compStats.international = { caps: 0, goals: 0, assists: 0, sumRatings: 0 };
    }
    if (gamesPlayed > 0) {
      p.compStats.international.caps += gamesPlayed;
      p.compStats.international.goals += goalsScored;
      p.compStats.international.sumRatings += intlRating * gamesPlayed;

      let form = Number(p.form) || 0;
      if (intlRating >= 7.8 || goalsScored > 0) form = Math.min(2, form + 1);
      else if (intlRating <= 5.6) form = Math.max(-2, form - 1);
      p.form = form;
      syncPlayerOvrFromForm(p);
    }

    // Risco pequeno e realista de lesão em jogo internacional (~3.5% por jogo atuado)
    let injured = false;
    if (gamesPlayed > 0 && !isGoalkeeper(p) && dutyRng.next() < gamesPlayed * 0.035) {
      p.matchStatus = "injury";
      p.injuryGames = 1 + (dutyRng.next() < 0.4 ? 1 : 0);
      p.injury = drawInjury("selecao", p.id, p.compStats.international.caps);
      injured = true;
    }

    returnReport.push({
      id: p.id,
      name: p.name,
      nationCode: cu.nation.code,
      nationName: cu.nation.name,
      isStarter: cu.isStarter,
      gamesPlayed,
      goals: goalsScored,
      rating: intlRating,
      fitnessAfter: p.fitness,
      injured,
    });
  });

  return returnReport;
}
