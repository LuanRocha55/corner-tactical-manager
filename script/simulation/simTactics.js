import { getEfootballPosition } from "../tactics/pitchTactics.js";
import { getFormMatchFactor } from "../core/appUtils.js";
import { slotEfficiency } from "../match/matchTactics.js";

export function getTacticalPositions(formation, customFormations = null, strict = false) {
  if (
    customFormations &&
    Array.isArray(customFormations[formation]) &&
    customFormations[formation].length === 11
  ) {
    // 0 é a borda do campo, não falta de valor: antes a vaga ia para o meio.
    const coord = (v) => (v == null || !Number.isFinite(Number(v)) ? 50 : Number(v));
    return customFormations[formation].map((slot) => ({
      x: coord(slot.l),
      y: coord(slot.t),
      pos: getEfootballPosition(coord(slot.t), coord(slot.l)),
    }));
  }

  const positions = {
    "3-1-4-2": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 25, y: 25, pos: "ZE" },
      { x: 25, y: 50, pos: "ZE" },
      { x: 25, y: 75, pos: "ZD" },
      { x: 40, y: 50, pos: "VOL" },
      { x: 55, y: 15, pos: "ME" },
      { x: 55, y: 35, pos: "MC" },
      { x: 55, y: 65, pos: "MC" },
      { x: 55, y: 85, pos: "MD" },
      { x: 80, y: 38, pos: "CA" },
      { x: 80, y: 62, pos: "CA" },
    ],
    "3-4-1-2": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 25, y: 25, pos: "ZE" },
      { x: 25, y: 50, pos: "ZE" },
      { x: 25, y: 75, pos: "ZD" },
      { x: 50, y: 15, pos: "ME" },
      { x: 50, y: 35, pos: "MC" },
      { x: 50, y: 65, pos: "MC" },
      { x: 50, y: 85, pos: "MD" },
      { x: 65, y: 50, pos: "MEI" },
      { x: 80, y: 38, pos: "CA" },
      { x: 80, y: 62, pos: "CA" },
    ],
    "3-4-2-1": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 25, y: 25, pos: "ZE" },
      { x: 25, y: 50, pos: "ZE" },
      { x: 25, y: 75, pos: "ZD" },
      { x: 50, y: 15, pos: "ME" },
      { x: 50, y: 35, pos: "MC" },
      { x: 50, y: 65, pos: "MC" },
      { x: 50, y: 85, pos: "MD" },
      { x: 65, y: 35, pos: "SA" },
      { x: 65, y: 65, pos: "SA" },
      { x: 82, y: 50, pos: "CA" },
    ],
    "4-1-2-1-2": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 28, y: 12, pos: "LE" },
      { x: 25, y: 35, pos: "ZE" },
      { x: 25, y: 65, pos: "ZD" },
      { x: 28, y: 88, pos: "LD" },
      { x: 40, y: 50, pos: "VOL" },
      { x: 55, y: 20, pos: "ME" },
      { x: 55, y: 80, pos: "MD" },
      { x: 68, y: 50, pos: "MEI" },
      { x: 82, y: 38, pos: "CA" },
      { x: 82, y: 62, pos: "CA" },
    ],
    "4-2-2-2": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 28, y: 12, pos: "LE" },
      { x: 25, y: 35, pos: "ZE" },
      { x: 25, y: 65, pos: "ZD" },
      { x: 28, y: 88, pos: "LD" },
      { x: 42, y: 35, pos: "VOL" },
      { x: 42, y: 65, pos: "VOL" },
      { x: 62, y: 25, pos: "MEI" },
      { x: 62, y: 75, pos: "MEI" },
      { x: 82, y: 38, pos: "CA" },
      { x: 82, y: 62, pos: "CA" },
    ],
    "4-2-4": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 28, y: 12, pos: "LE" },
      { x: 25, y: 35, pos: "ZE" },
      { x: 25, y: 65, pos: "ZD" },
      { x: 28, y: 88, pos: "LD" },
      { x: 50, y: 35, pos: "MC" },
      { x: 50, y: 65, pos: "MC" },
      { x: 75, y: 15, pos: "PE" },
      { x: 82, y: 38, pos: "CA" },
      { x: 82, y: 62, pos: "CA" },
      { x: 75, y: 85, pos: "PD" },
    ],
    "4-3-1-2": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 28, y: 12, pos: "LE" },
      { x: 25, y: 35, pos: "ZE" },
      { x: 25, y: 65, pos: "ZD" },
      { x: 28, y: 88, pos: "LD" },
      { x: 50, y: 25, pos: "MC" },
      { x: 50, y: 50, pos: "MC" },
      { x: 50, y: 75, pos: "MC" },
      { x: 65, y: 50, pos: "MEI" },
      { x: 82, y: 38, pos: "CA" },
      { x: 82, y: 62, pos: "CA" },
    ],
    "4-3-2-1": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 28, y: 12, pos: "LE" },
      { x: 25, y: 35, pos: "ZE" },
      { x: 25, y: 65, pos: "ZD" },
      { x: 28, y: 88, pos: "LD" },
      { x: 50, y: 25, pos: "MC" },
      { x: 50, y: 50, pos: "MC" },
      { x: 50, y: 75, pos: "MC" },
      { x: 68, y: 35, pos: "SA" },
      { x: 68, y: 65, pos: "SA" },
      { x: 82, y: 50, pos: "CA" },
    ],
    "4-4-1-1": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 28, y: 12, pos: "LE" },
      { x: 25, y: 35, pos: "ZE" },
      { x: 25, y: 65, pos: "ZD" },
      { x: 28, y: 88, pos: "LD" },
      { x: 50, y: 15, pos: "ME" },
      { x: 50, y: 35, pos: "MC" },
      { x: 50, y: 65, pos: "MC" },
      { x: 50, y: 85, pos: "MD" },
      { x: 68, y: 50, pos: "SA" },
      { x: 82, y: 50, pos: "CA" },
    ],
    "4-5-1": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 28, y: 12, pos: "LE" },
      { x: 25, y: 35, pos: "ZE" },
      { x: 25, y: 65, pos: "ZD" },
      { x: 28, y: 88, pos: "LD" },
      { x: 42, y: 50, pos: "VOL" },
      { x: 55, y: 15, pos: "ME" },
      { x: 55, y: 35, pos: "MC" },
      { x: 55, y: 65, pos: "MC" },
      { x: 55, y: 85, pos: "MD" },
      { x: 82, y: 50, pos: "CA" },
    ],
    "5-2-1-2": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 25, y: 12, pos: "LE" },
      { x: 22, y: 30, pos: "ZE" },
      { x: 22, y: 50, pos: "ZE" },
      { x: 22, y: 70, pos: "ZD" },
      { x: 25, y: 88, pos: "LD" },
      { x: 45, y: 35, pos: "MC" },
      { x: 45, y: 65, pos: "MC" },
      { x: 60, y: 50, pos: "MEI" },
      { x: 80, y: 38, pos: "CA" },
      { x: 80, y: 62, pos: "CA" },
    ],
    "4-3-3": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 20, y: 15, pos: "LE" },
      { x: 18, y: 35, pos: "ZE" },
      { x: 18, y: 65, pos: "ZD" },
      { x: 20, y: 85, pos: "LD" },
      { x: 35, y: 50, pos: "MC" },
      { x: 50, y: 25, pos: "MC" },
      { x: 50, y: 75, pos: "MC" },
      { x: 78, y: 20, pos: "PE" },
      { x: 78, y: 80, pos: "PD" },
      { x: 92, y: 50, pos: "CA" },
    ],
    "4-4-2": [
      { x: 7, y: 50, pos: "GOL" },
      { x: 25, y: 15, pos: "LE" },
      { x: 22, y: 35, pos: "ZE" },
      { x: 22, y: 65, pos: "ZD" },
      { x: 25, y: 85, pos: "LD" },
      { x: 50, y: 15, pos: "ME" },
      { x: 50, y: 35, pos: "MC" },
      { x: 50, y: 65, pos: "MC" },
      { x: 50, y: 85, pos: "MD" },
      { x: 85, y: 35, pos: "CA" },
      { x: 85, y: 65, pos: "CA" },
    ],
    "4-2-3-1": [
      { x: 5, y: 50, pos: "GOL" },
      { x: 20, y: 15, pos: "LE" },
      { x: 18, y: 35, pos: "ZE" },
      { x: 18, y: 65, pos: "ZD" },
      { x: 20, y: 85, pos: "LD" },
      { x: 35, y: 35, pos: "VOL" },
      { x: 35, y: 65, pos: "VOL" },
      { x: 65, y: 50, pos: "MEI" },
      { x: 78, y: 15, pos: "PE" },
      { x: 78, y: 85, pos: "PD" },
      { x: 92, y: 50, pos: "CA" },
    ],
    "3-5-2": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 25, y: 25, pos: "ZE" },
      { x: 25, y: 50, pos: "ZE" },
      { x: 25, y: 75, pos: "ZD" },
      { x: 45, y: 12, pos: "LE" },
      { x: 45, y: 88, pos: "LD" },
      { x: 45, y: 50, pos: "MC" },
      { x: 55, y: 35, pos: "MC" },
      { x: 55, y: 65, pos: "MC" },
      { x: 80, y: 38, pos: "CA" },
      { x: 80, y: 62, pos: "CA" },
    ],
    "5-4-1": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 25, y: 12, pos: "LE" },
      { x: 22, y: 30, pos: "ZE" },
      { x: 22, y: 50, pos: "ZE" },
      { x: 22, y: 70, pos: "ZD" },
      { x: 25, y: 88, pos: "LD" },
      { x: 45, y: 15, pos: "ME" },
      { x: 45, y: 38, pos: "MC" },
      { x: 45, y: 62, pos: "MC" },
      { x: 45, y: 85, pos: "MD" },
      { x: 82, y: 50, pos: "CA" },
    ],
    "4-1-4-1": [
      { x: 7, y: 50, pos: "GOL" },
      { x: 25, y: 15, pos: "LE" },
      { x: 22, y: 35, pos: "ZE" },
      { x: 22, y: 65, pos: "ZD" },
      { x: 25, y: 85, pos: "LD" },
      { x: 40, y: 50, pos: "VOL" },
      { x: 60, y: 15, pos: "ME" },
      { x: 60, y: 35, pos: "MC" },
      { x: 60, y: 65, pos: "MC" },
      { x: 60, y: 85, pos: "MD" },
      { x: 85, y: 50, pos: "CA" },
    ],
    "3-4-3": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 25, y: 25, pos: "ZE" },
      { x: 25, y: 50, pos: "ZE" },
      { x: 25, y: 75, pos: "ZD" },
      { x: 50, y: 15, pos: "ME" },
      { x: 50, y: 38, pos: "MC" },
      { x: 50, y: 62, pos: "MC" },
      { x: 50, y: 85, pos: "MD" },
      { x: 75, y: 20, pos: "PE" },
      { x: 82, y: 50, pos: "CA" },
      { x: 75, y: 80, pos: "PD" },
    ],
    "5-3-2": [
      { x: 8, y: 50, pos: "GOL" },
      { x: 25, y: 12, pos: "LE" },
      { x: 22, y: 30, pos: "ZE" },
      { x: 22, y: 50, pos: "ZE" },
      { x: 22, y: 70, pos: "ZD" },
      { x: 25, y: 88, pos: "LD" },
      { x: 50, y: 25, pos: "MC" },
      { x: 45, y: 50, pos: "MC" },
      { x: 50, y: 75, pos: "MC" },
      { x: 80, y: 38, pos: "CA" },
      { x: 80, y: 62, pos: "CA" },
    ],
  };
  return positions[formation] || (strict ? null : positions["4-4-2"]);
}

export const isBuiltInFormation = (name) => getTacticalPositions(name, null, true) !== null;

const INFER_LINE_OF = {
  GOL: 0, GL: 0,
  ZAG: 1, ZE: 1, ZD: 1, LE: 1, LD: 1,
  VOL: 2, MC: 2, ME: 2, MD: 2, MEI: 2,
  PE: 3, PD: 3, SA: 3, CA: 3,
};

const INFER_CANDIDATES = [
  "4-3-3", "4-4-2", "4-2-3-1", "3-5-2", "3-4-3",
  "4-5-1", "4-1-4-1", "5-3-2", "5-4-1", "4-2-4",
];

/**
 * Formação do adversário pelas posições dos 11 (D-M-A).
 * Se a contagem exata não for uma formação nativa, escolhe a nativa
 * que melhor encaixa as aptidões naturais (evita improvisações desnecessárias).
 */
export function inferFormation(players) {
  const list = (players || []).filter(Boolean);
  const lines = [0, 0, 0, 0];
  list.forEach((p) => { lines[INFER_LINE_OF[p?.aptitude?.[0]] ?? 2]++; });
  const exact = `${lines[1]}-${lines[2]}-${lines[3]}`;
  if (isBuiltInFormation(exact)) return exact;

  let bestName = "4-3-3";
  let bestScore = -1;
  for (const name of INFER_CANDIDATES) {
    const slots = getTacticalPositions(name);
    const assigned = smartAssignToSlots(list, name);
    let score = 0;
    for (let i = 0; i < slots.length; i++) {
      const p = assigned[i];
      if (!p) continue;
      const slotPos = normalizePos(slots[i].pos);
      const apt = (p.aptitude || ["MC"]).map(normalizePos);
      if (apt[0] === slotPos) score += 4;
      else if (apt.includes(slotPos)) score += 2;
      else if (getRole(apt[0]) === getRole(slotPos)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestName = name;
    }
  }
  return bestName;
}

/** XI na ordem dos slots: tática da Prancheta fica como está; senão, encaixe automático. */
export function startingElevenFor(players, formation, customFormations = null) {
  const preserved = Array.isArray(customFormations?.[formation]) && customFormations[formation].length === 11;
  return preserved ? [...players] : smartAssignToSlots(players, formation, customFormations);
}

function normalizePos(pos) {
  return pos === "GL" ? "GOL" : pos;
}

function getRole(pos) {
  const n = normalizePos(pos);
  if (n === "GOL") return "gk";
  if (["ZE", "ZD", "LE", "LD"].includes(n)) return "def";
  if (["VOL", "MC", "MEI", "ME", "MD"].includes(n)) return "mid";
  if (["CA", "SA", "PE", "PD"].includes(n)) return "atk";
  return "mid";
}

function getPlayerOvr(p) {
  return Number(p?.rating ?? p?.ovr) || 0;
}

export function smartAssignToSlots(players, formation, customFormations = null) {
  const tacticalPos = getTacticalPositions(formation, customFormations);
  const assigned = new Array(11).fill(null);
  const expelled = (players || []).filter((p) => p && p.isExpelled);
  const unassigned = (players || []).filter((p) => p && !p.isExpelled);

  const extractBestPrimary = (targetPos) => {
    let bestIdx = -1;
    let bestOvr = -1;
    for (let i = 0; i < unassigned.length; i++) {
      const p = unassigned[i];
      const mainPos = normalizePos(p.aptitude?.[0] || "MC");
      if (mainPos === targetPos) {
        const ovr = getPlayerOvr(p);
        if (ovr > bestOvr) {
          bestOvr = ovr;
          bestIdx = i;
        }
      }
    }
    return bestIdx !== -1 ? unassigned.splice(bestIdx, 1)[0] : null;
  };

  const extractBestPlayer = (preferredPosList) => {
    let bestIdx = -1;
    let bestScore = -1;

    for (let i = 0; i < unassigned.length; i++) {
      const p = unassigned[i];
      const normApt = (p.aptitude || ["MC"]).map(normalizePos);
      const mainPos = normApt[0] || "MC";
      let matchScore = -1;

      const posIdx = preferredPosList.indexOf(mainPos);
      if (posIdx !== -1) {
        matchScore = preferredPosList.length - posIdx;
      } else if (normApt.some((ap) => preferredPosList.includes(ap))) {
        matchScore = 0;
      }

      if (matchScore >= 0) {
        const score = matchScore * 1000 + getPlayerOvr(p);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }

    if (bestIdx !== -1) {
      return unassigned.splice(bestIdx, 1)[0];
    }
    return null;
  };

  const fallbackMap = {
    GOL: ["GOL"],
    ZE: ["ZE", "ZD", "VOL"],
    ZD: ["ZD", "ZE", "LD", "VOL"],
    LE: ["LE", "ME", "PE"],
    LD: ["LD", "MD", "PD"],
    VOL: ["VOL", "MC", "ZE", "ZD"],
    MC: ["MC", "VOL", "MEI", "ME", "MD"],
    ME: ["ME", "LE", "PE", "MC"],
    MD: ["MD", "LD", "PD", "MC"],
    MEI: ["MEI", "MC", "SA", "PE", "PD"],
    PE: ["PE", "ME", "SA", "PD"],
    PD: ["PD", "MD", "SA", "PE"],
    SA: ["SA", "CA", "MEI", "PE", "PD"],
    CA: ["CA", "SA", "PE", "PD"],
  };

  // Fase 1A: Preenchimento estrito pela posição primária exata (evita que ZE roube LE/LD)
  tacticalPos.forEach((slot, sIdx) => {
    if (assigned[sIdx]) return;
    const normSlot = normalizePos(slot.pos);
    const exactPlayer = extractBestPrimary(normSlot);
    if (exactPlayer) assigned[sIdx] = exactPlayer;
  });

  // Fase 1B: Preenchimento restante por fallback / aptidão secundária
  tacticalPos.forEach((slot, sIdx) => {
    if (assigned[sIdx]) return;
    const normSlot = normalizePos(slot.pos);
    const preferred = fallbackMap[normSlot] || [normSlot];
    const bestPlayer = extractBestPlayer(preferred);
    if (bestPlayer) assigned[sIdx] = bestPlayer;
  });

  // Fase 2: Preenchimento por mesmo papel (nunca coloca GK na linha nesta fase)
  tacticalPos.forEach((slot, sIdx) => {
    if (assigned[sIdx]) return;
    const slotRole = getRole(slot.pos);
    let bestIdx = -1;
    let bestOvr = -1;

    for (let i = 0; i < unassigned.length; i++) {
      const p = unassigned[i];
      const pRole = getRole(p.aptitude?.[0] || "MC");
      if (pRole === slotRole) {
        const ovr = getPlayerOvr(p);
        if (ovr > bestOvr) {
          bestOvr = ovr;
          bestIdx = i;
        }
      }
    }
    if (bestIdx !== -1) {
      assigned[sIdx] = unassigned.splice(bestIdx, 1)[0];
    }
  });

  // Fase 3: Restantes ativos por maior OVR
  unassigned.sort((a, b) => getPlayerOvr(b) - getPlayerOvr(a));
  tacticalPos.forEach((_, sIdx) => {
    if (assigned[sIdx]) return;
    if (unassigned.length > 0) {
      assigned[sIdx] = unassigned.shift();
    }
  });

  // Preserva os expulsos nos slots vagos para manter os índices dos 11 slots consistentes
  tacticalPos.forEach((_, sIdx) => {
    if (!assigned[sIdx] && expelled.length > 0) {
      assigned[sIdx] = expelled.shift();
    }
  });

  // Alinha zagueiros por pé natural (Canhoto na ZE, Destro na ZD)
  const isNaturalCB = (p) =>
    Array.isArray(p?.aptitude) &&
    (p.aptitude.includes("ZE") || p.aptitude.includes("ZD"));
  for (let i = 0; i < tacticalPos.length; i++) {
    if (normalizePos(tacticalPos[i]?.pos) !== "ZE" || !assigned[i]) continue;
    if (assigned[i].foot !== "Destro" || !isNaturalCB(assigned[i])) continue;
    const swapIdx = tacticalPos.findIndex(
      (slot, j) =>
        j !== i &&
        normalizePos(slot?.pos) === "ZD" &&
        assigned[j] &&
        assigned[j].foot === "Canhoto" &&
        isNaturalCB(assigned[j]),
    );
    if (swapIdx !== -1) {
      [assigned[i], assigned[swapIdx]] = [assigned[swapIdx], assigned[i]];
    }
  }

  return assigned.filter(Boolean);
}

export function calculateMatchPowers(
  activePlayers,
  currentFormation,
  currentPlaystyle = "balanced",
  customFormations = null,
) {
  const tacticalPos = getTacticalPositions(currentFormation, customFormations);
  const list = activePlayers || [];

  let atkSum = 0;
  let defSum = 0;
  let ctrlSum = 0;
  let atkCount = 0;
  let defCount = 0;
  let ctrlCount = 0;
  let speedSum = 0;
  let onPitchCount = 0;
  const counts = { def: 0, mid: 0, atk: 0, vol: 0 };

  list.forEach((p, i) => {
    if (!p || p.isExpelled) return;
    onPitchCount++;

    const slot = tacticalPos[i] || { pos: "MC" };
    const normSlot = normalizePos(slot.pos);
    const slotRole = getRole(normSlot);
    const { efficiency } = slotEfficiency(p, normSlot);

    const s = p.stats || {};
    const baseFin = s.fin ?? s.sho ?? 50;
    const baseVel = s.vel ?? s.spd ?? s.pac ?? 50;
    const basePas = s.pas ?? 50;
    const baseDri = s.dri ?? 50;
    const baseDef = s.def ?? s.mar ?? 50;
    const baseFis = s.fis ?? s.phy ?? 50;
    const gkDef =
      ((s.alc ?? 70) + (s.seg ?? 70) + (s.ref ?? 70) + (s.pos ?? 70)) / 4;

    const clampedStamina = Math.max(5, Math.min(100, p.currentStamina ?? 100));
    const staminaFactor = 0.5 + clampedStamina / 200;
    const formFactor = getFormMatchFactor(p.form);
    const injuryFactor = p.isInjured ? 0.72 : 1.0;
    const isLeftDef = normSlot === "ZE" || normSlot === "LE";
    const isRightDef = normSlot === "ZD" || normSlot === "LD";
    const footMatchesDef =
      (isLeftDef && (p.foot === "Canhoto" || p.foot === "Ambidestro")) ||
      (isRightDef && (p.foot === "Destro" || p.foot === "Ambidestro"));
    const footDefBonus = footMatchesDef ? 1.015 : 1.0;
    const footCtrlBonus = footMatchesDef ? 1.02 : 1.0;

    const pAtk = (baseFin * 0.55 + baseVel * 0.25 + baseDri * 0.2) * staminaFactor * formFactor * efficiency * injuryFactor;
    const pDef =
      (slotRole === "gk" ? gkDef : baseDef * 0.72 + baseFis * 0.28) *
      staminaFactor *
      formFactor *
      efficiency *
      injuryFactor *
      footDefBonus;
    const pCtrl = (basePas * 0.65 + baseDri * 0.35) * staminaFactor * formFactor * efficiency * injuryFactor * footCtrlBonus;

    if (slotRole === "gk") {
      defSum += pDef * 1.15;
      defCount += 1.15;
    } else if (slotRole === "def") {
      defSum += pDef;
      defCount++;
      ctrlSum += pCtrl * 0.45;
      ctrlCount += 0.45;
      counts.def++;
    } else if (slotRole === "mid") {
      ctrlSum += pCtrl * 1.1;
      ctrlCount += 1.1;
      atkSum += pAtk * 0.55;
      atkCount += 0.55;
      defSum += pDef * 0.55;
      defCount += 0.55;
      counts.mid++;
      if (normSlot === "VOL") counts.vol++;
    } else if (slotRole === "atk") {
      atkSum += pAtk * 1.15;
      atkCount += 1.15;
      ctrlSum += pCtrl * 0.45;
      ctrlCount += 0.45;
      speedSum += baseVel * staminaFactor * efficiency;
      counts.atk++;
    }
  });

  if (onPitchCount === 0) {
    return { atk: 10, def: 10, control: 10, chanceMod: 1.0, awayChanceMod: 1.0 };
  }

  const manpowerFactor = Math.min(1.0, onPitchCount / 11);
  let atk = (atkCount > 0 ? atkSum / atkCount : 50) * manpowerFactor;
  let def = (defCount > 0 ? defSum / defCount : 50) * manpowerFactor;
  let control = (ctrlCount > 0 ? ctrlSum / ctrlCount : 50) * manpowerFactor;

  // Sem estilo nem bônus de formação: a Prancheta mostra os dois.
  const base = { atk, def, control };
  const avgSpeed = speedSum / (counts.atk || 1);

  let chanceMod = 1.0;
  let awayChanceMod = 1.0;

  if (currentPlaystyle === "retranca") {
    def *= 1.25;
    atk *= 0.78;
    chanceMod = 0.65;
    awayChanceMod = 0.80;
  } else if (currentPlaystyle === "ataque total") {
    atk *= 1.25;
    def *= 0.78;
    chanceMod = 1.35;
    awayChanceMod = 1.25;
  } else if (currentPlaystyle === "possession") {
    control *= 1.30;
    chanceMod = 1.08;
    awayChanceMod = 0.85;
  } else if (currentPlaystyle === "contra ataque") {
    def *= 1.15;
    atk *= 1.08;
    if (avgSpeed > 75) chanceMod = 1.25;
  }

  if (counts.vol >= 2) def *= 1.08;
  if (counts.atk >= 3) chanceMod *= 1.08;
  if (counts.mid >= 4) control *= 1.1;

  return {
    atk,
    def,
    control,
    chanceMod,
    awayChanceMod,
    base,
    counts,
    avgSpeed,
  };
}

/** Quanto cada estilo cansa o time em relação ao normal. */
export const STYLE_STAMINA_DRAIN = Object.freeze({
  "contra ataque": 0.85,
  "ataque total": 1.45,
  retranca: 0.65,
});

/** Nome de cada estilo de jogo na tela. */
export const PLAYSTYLE_LABELS = {
  possession: "Posse",
  "contra ataque": "Contra-ataque",
  "ataque total": "Ataque total",
  retranca: "Retranca",
};

// Vantagem do mando na leitura do confronto, em OVR (a mesma do favoritismo do pré-jogo).
const RIVAL_HOME_EDGE = 2;

/**
 * Estilo de jogo do rival, sem sorteio: sai do confronto. Bem mais fraco, fecha-se
 * (Retranca); bem mais forte, vai para cima (Ataque total). No meio-termo joga do
 * jeito do elenco: atacantes mais fortes que o meio pedem Contra-ataque, senão Posse.
 */
export function rivalPlaystyle(rivalXI, userXI, { rivalAtHome = false, neutral = false } = {}) {
  const avg = (list) => {
    const on = (list || []).filter(Boolean);
    return on.length ? on.reduce((sum, p) => sum + getPlayerOvr(p), 0) / on.length : 0;
  };
  const diff = avg(rivalXI) - avg(userXI) + (neutral ? 0 : rivalAtHome ? RIVAL_HOME_EDGE : -RIVAL_HOME_EDGE);
  if (diff <= -7) return "retranca";
  if (diff >= 7) return "ataque total";
  const roleAvg = (role) => avg((rivalXI || []).filter((p) => p && getRole(p.aptitude?.[0] || "MC") === role));
  if (diff < -2) return "contra ataque";
  return roleAvg("atk") > roleAvg("mid") ? "contra ataque" : "possession";
}

/**
 * Como o rival entra em campo: formação pelas posições dos 11, a ordem deles nas vagas
 * (índices em `rivalXI`, que não muda de ordem) e o estilo. Usado no pré-jogo e na partida.
 */
export function rivalPlan(rivalXI, userXI, options) {
  const list = (rivalXI || []).filter(Boolean);
  // Seleção já vem escalada: a formação é dela e os 11 estão na ordem das vagas.
  if (options?.formation) {
    return { formation: options.formation, order: list.map((p) => rivalXI.indexOf(p)), style: rivalPlaystyle(list, userXI, options) };
  }
  const formation = inferFormation(list);
  const order = smartAssignToSlots(list, formation).map((p) => (rivalXI || []).indexOf(p));
  return { formation, order, style: rivalPlaystyle(list, userXI, options) };
}
