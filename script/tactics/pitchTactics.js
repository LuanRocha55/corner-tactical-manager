import {
  squad,
  formations,
  ensureCaptain,
  saveToLocal,
  saveTacticsToLocal,
} from "../core/appCore.js";
import { isGoalkeeper, getEffectiveOvr } from "../core/appUtils.js";

export function toVisualPitchCoords(t, l) {
  const safeTop = Math.max(0, Math.min(100, Number(t) ?? 50));
  const safeLeft = Math.max(0, Math.min(100, Number(l) ?? 50));
  return {
    t: Number((11 + (safeTop / 100) * 78).toFixed(2)),
    l: Number((8 + (safeLeft / 100) * 84).toFixed(2)),
  };
}

export function fromVisualPitchCoords(visualTop, visualLeft) {
  const logicalT = Math.max(
    0,
    Math.min(100, Math.round(((Number(visualTop) - 11) / 78) * 100)),
  );
  const logicalL = Math.max(
    0,
    Math.min(100, Math.round(((Number(visualLeft) - 8) / 84) * 100)),
  );
  return { t: logicalT, l: logicalL };
}

export function getEfootballPosition(top, left) {
  // Fatias exatas de 1/7 (~14.2857%) alinhadas com .pitch-grid
  const slice = Math.floor(Number(left) / (100 / 7));

  // Coluna 0: Sempre GOL
  if (slice <= 0) return "GOL";

  // DEFINIÇÃO DAS 4 FAIXAS HORIZONTAIS (0-25 / 25-50 / 50-75 / 75-100)
  if (top < 25 || top > 75) {
    const side = top < 25 ? "E" : "D"; // E para Esquerda, D para Direito
    if (slice <= 2) return "L" + side; // LE ou LD
    if (slice <= 4) return "M" + side; // ME ou MD
    return "P" + side; // PE ou PD
  }

  // CORREDOR CENTRAL (25-75)
  const isLeftCenter = top < 50;
  if (slice === 1) return isLeftCenter ? "ZE" : "ZD";
  if (slice === 2) return "VOL";
  if (slice === 3) return "MC";
  if (slice === 4) return "MEI";

  // ZONA DE ATAQUE FINAL (Coluna 6 ou l >= 84 para CA)
  if (left >= 84) return "CA";
  if (slice === 5) return "SA";
  return "CA";
}

export function checkPositionFit(player, currentZone) {
  if (!player || !currentZone || !player.aptitude) return "fit-perfect";
  const zone = currentZone === "GL" ? "GOL" : currentZone;
  const isApt = player.aptitude.some((pos) => (pos === "GL" ? "GOL" : pos) === zone);
  return isApt ? "fit-perfect" : "fit-warning";
}

export function autoFillTeam() {
  const currentFormat = document.getElementById("formationSelect")?.value;
  const format = formations[currentFormat];
  if (!format) return;

  // Mapeia cada slot da formação para a zona e preferência de pé
  const requiredPositions = format.map((pos, index) => {
    const zone = getEfootballPosition(pos.t, pos.l);
    let preferredFoot = null;
    if (["ZE", "LE"].includes(zone)) preferredFoot = "Canhoto";
    if (["ZD", "LD"].includes(zone)) preferredFoot = "Destro";

    return { zone, index, preferredFoot };
  });

  // Ordem de prioridade de preenchimento
  const FILL_ORDER = [
    "GOL",
    "CA",
    "SA",
    "PE",
    "PD",
    "MEI",
    "MC",
    "VOL",
    "ME",
    "MD",
    "LE",
    "LD",
    "ZE",
    "ZD",
  ];
  const sortedRequired = [...requiredPositions].sort((a, b) => {
    const ai = FILL_ORDER.indexOf(a.zone);
    const bi = FILL_ORDER.indexOf(b.zone);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  // Coleta os jogadores aptos do Principal ordenados por OVR efetivo;
  // o Time B só entra se o Principal não tiver 11 (promovendo quem subir).
  const getOvr = (p) => getEffectiveOvr(p);
  const eligiblePlayers = [...squad]
    .filter((p) => p && p.matchStatus !== "red" && p.matchStatus !== "injury")
    .sort((a, b) => getOvr(b) - getOvr(a));
  const principalPool = eligiblePlayers.filter((p) => p.group !== "B");
  const bPool = eligiblePlayers.filter((p) => p.group === "B");
  const availablePlayers = [...principalPool];
  while (availablePlayers.length < 11 && bPool.length > 0) {
    const promoted = bPool.shift();
    promoted.group = "principal";
    availablePlayers.push(promoted);
  }
  availablePlayers.sort((a, b) => getOvr(b) - getOvr(a));

  const newTitulares = new Array(11).fill(null);
  const assignedIds = new Set();

  // Seleciona para cada posição o melhor candidato ponderando OVR, aptidão primária e pé natural
  sortedRequired.forEach((req) => {
    let best = null;
    let bestScore = -Infinity;

    for (const p of availablePlayers) {
      if (assignedIds.has(p.id) || !Array.isArray(p.aptitude)) continue;
      const normApts = p.aptitude.map((pos) => (pos === "GL" ? "GOL" : pos));
      if (!normApts.includes(req.zone)) continue;

      const isPrimary = normApts[0] === req.zone;
      const footMatches = Boolean(
        req.preferredFoot &&
          (p.foot === req.preferredFoot || p.foot === "Ambidestro"),
      );
      const score = getOvr(p) + (isPrimary ? 2.5 : 0) + (footMatches ? 2.0 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }

    if (best) {
      newTitulares[req.index] = best;
      assignedIds.add(best.id);
    }
  });

  // Alinhamento de lados para zagueiros: canhoto na ZE e destro na ZD
  const isNaturalCB = (p) =>
    Array.isArray(p?.aptitude) &&
    (p.aptitude.includes("ZE") || p.aptitude.includes("ZD"));
  for (let i = 0; i < requiredPositions.length; i++) {
    if (requiredPositions[i]?.zone !== "ZE" || !newTitulares[i]) continue;
    if (newTitulares[i].foot !== "Destro" || !isNaturalCB(newTitulares[i])) continue;
    const swapIdx = requiredPositions.findIndex(
      (r, j) =>
        j !== i &&
        r.zone === "ZD" &&
        newTitulares[j] &&
        newTitulares[j].foot === "Canhoto" &&
        isNaturalCB(newTitulares[j]),
    );
    if (swapIdx !== -1) {
      [newTitulares[i], newTitulares[swapIdx]] = [
        newTitulares[swapIdx],
        newTitulares[i],
      ];
    }
  }

  // Passo 4: Vagas restantes com os melhores que sobraram (evitando colocar goleiro na linha se houver jogador de linha)
  newTitulares.forEach((p, i) => {
    if (!p) {
      const zone = requiredPositions[i]?.zone;
      const needGK = zone === "GOL";
      let next = availablePlayers.find(
        (pl) => !assignedIds.has(pl.id) && (needGK ? isGoalkeeper(pl) : !isGoalkeeper(pl)),
      );
      if (!next) {
        next = availablePlayers.find((pl) => !assignedIds.has(pl.id));
      }
      if (next) {
        newTitulares[i] = next;
        assignedIds.add(next.id);
      }
    }
  });

  // Mantém o array compacto (sem buracos null)
  const finalSquad = [];
  newTitulares.forEach((p) => {
    if (p) {
      p.status = "titular";
      finalSquad.push(p);
    }
  });

  const reserves = squad.filter((p) => p && !assignedIds.has(p.id));
  reserves.sort((a, b) => (a.group === "B" ? 1 : 0) - (b.group === "B" ? 1 : 0));
  reserves.forEach((p) => {
    p.status = "reserva";
    finalSquad.push(p);
  });

  squad.length = 0;
  squad.push(...finalSquad);
  ensureCaptain();
  saveToLocal();
}

export function swapTitulares(id1, id2) {
  const idx1 = squad.slice(0, 11).findIndex((p) => p && p.id === id1);
  const idx2 = squad.slice(0, 11).findIndex((p) => p && p.id === id2);

  if (idx1 === -1 || idx2 === -1 || idx1 === idx2) return;

  [squad[idx1], squad[idx2]] = [squad[idx2], squad[idx1]];
  if (squad[idx1]) squad[idx1].status = "titular";
  if (squad[idx2]) squad[idx2].status = "titular";
  saveToLocal();
}

export function handlePlayerMove(playerId, dropX, dropY, offsetX = 0, offsetY = 0) {
  const pitchEl = document.getElementById("pitch");
  const formationSelect = document.getElementById("formationSelect");
  if (!pitchEl || !formationSelect) return;

  const rect = pitchEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const targetX = dropX - (Number(offsetX) || 0);
  const targetY = dropY - (Number(offsetY) || 0);
  let left = ((targetX - rect.left) / rect.width) * 100;
  let top = ((targetY - rect.top) / rect.height) * 100;

  // Converte posição visual no campo (margens internas seguras) para coordenadas lógicas
  const logical = fromVisualPitchCoords(top, left);
  left = logical.l;
  top = logical.t;

  const pIndex = squad.slice(0, 11).findIndex((p) => p && p.id === playerId);

  if (pIndex !== -1) {
    const currentFormat = formationSelect.value;
    if (formations[currentFormat] && formations[currentFormat][pIndex]) {
      formations[currentFormat][pIndex].l = left;
      formations[currentFormat][pIndex].t = top;
      saveTacticsToLocal();
    }
  }
}
