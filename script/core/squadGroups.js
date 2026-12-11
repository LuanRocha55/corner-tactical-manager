export const PRINCIPAL_MAX = 23;
export const BENCH_MAX = 12;

export const GROUP_PRINCIPAL = "principal";
export const GROUP_B = "B";

export function isPrincipalGroup(p) {
  return !p || p.group !== GROUP_B;
}

export function isGroupB(p) {
  return Boolean(p) && p.group === GROUP_B;
}

export function primaryPosition(p) {
  const pos = p?.aptitude?.[0];
  return pos === "GL" ? "GOL" : pos || "MC";
}

export function positionLine(pos) {
  if (pos === "GOL") return "GOL";
  if (["ZE", "ZD", "LE", "LD"].includes(pos)) return "DEF";
  if (["PE", "PD", "SA", "CA"].includes(pos)) return "ATT";
  return "MID";
}

function playerOvrValue(p) {
  const v = Number(p?.ovr ?? p?.rating ?? p?.baseOvr);
  return Number.isFinite(v) ? v : 0;
}

function playerAgeValue(p) {
  const v = Number(p?.age);
  return Number.isFinite(v) && v > 0 ? v : 999;
}

function playerIdValue(p) {
  const v = Number(p?.id);
  return Number.isFinite(v) ? v : 0;
}

export function comparePlayers(a, b) {
  const ovrDiff = playerOvrValue(b) - playerOvrValue(a);
  if (ovrDiff !== 0) return ovrDiff;
  const ageDiff = playerAgeValue(a) - playerAgeValue(b);
  if (ageDiff !== 0) return ageDiff;
  const idDiff = playerIdValue(a) - playerIdValue(b);
  if (idDiff !== 0) return idDiff;
  return String(a?.name || "").localeCompare(String(b?.name || ""));
}

export function countPrincipal(players) {
  if (!Array.isArray(players)) return 0;
  return players.filter((p) => p && p.group === GROUP_PRINCIPAL).length;
}

export function groupForNewSigning(players) {
  return countPrincipal(players) < PRINCIPAL_MAX ? GROUP_PRINCIPAL : GROUP_B;
}

const LINE_QUOTAS = { DEF: 6, MID: 6, ATT: 4 };

export function pickPrincipal23(players) {
  const list = (Array.isArray(players) ? players : []).filter(Boolean);
  if (list.length <= PRINCIPAL_MAX) return [...list];
  const sorted = [...list].sort(comparePlayers);
  const picked = [];
  const pickedSet = new Set();
  const take = (p) => {
    if (p && !pickedSet.has(p)) {
      pickedSet.add(p);
      picked.push(p);
    }
  };
  const takeBest = (filterFn, count) => {
    let taken = 0;
    for (const p of sorted) {
      if (taken >= count) break;
      if (!pickedSet.has(p) && filterFn(p)) {
        take(p);
        taken++;
      }
    }
  };
  const lineCount = (line) =>
    picked.filter((p) => positionLine(primaryPosition(p)) === line).length;

  takeBest((p) => primaryPosition(p) === "GOL", 2);
  takeBest((p) => primaryPosition(p) === "LE", 1);
  takeBest((p) => primaryPosition(p) === "LD", 1);
  takeBest((p) => primaryPosition(p) === "PE", 1);
  takeBest((p) => primaryPosition(p) === "PD", 1);
  for (const line of ["DEF", "MID", "ATT"]) {
    const missing = Math.max(0, LINE_QUOTAS[line] - lineCount(line));
    if (missing > 0) {
      takeBest((p) => positionLine(primaryPosition(p)) === line, missing);
    }
  }
  for (const p of sorted) {
    if (picked.length >= PRINCIPAL_MAX) break;
    take(p);
  }
  return picked;
}

export function ensureTitularesPrincipal(players) {
  if (!Array.isArray(players)) return false;
  const bTitulares = players.filter(
    (p) => p && p.status === "titular" && p.group === GROUP_B,
  );
  if (bTitulares.length === 0) return false;
  const principalReservas = players
    .filter((p) => p && p.status !== "titular" && p.group === GROUP_PRINCIPAL)
    .sort(comparePlayers);
  let changed = false;
  for (const titular of bTitulares) {
    const reserva = principalReservas.pop();
    if (!reserva) break;
    titular.group = GROUP_PRINCIPAL;
    reserva.group = GROUP_B;
    changed = true;
  }
  return changed;
}

export function organizeSquadGroups(players) {
  if (!Array.isArray(players)) return { principalCount: 0 };
  const picked = new Set(pickPrincipal23(players));
  for (const p of players) {
    if (!p) continue;
    p.group = picked.has(p) ? GROUP_PRINCIPAL : GROUP_B;
  }
  ensureTitularesPrincipal(players);
  return { principalCount: countPrincipal(players) };
}

export function enforcePrincipalCap(players) {
  if (!Array.isArray(players)) return false;
  const principal = players
    .filter((p) => p && p.group === GROUP_PRINCIPAL)
    .sort(comparePlayers);
  let changed = false;
  if (principal.length > PRINCIPAL_MAX) {
    for (const p of principal.slice(PRINCIPAL_MAX)) {
      p.group = GROUP_B;
      changed = true;
    }
  }
  if (ensureTitularesPrincipal(players)) changed = true;
  return changed;
}

export const SQUAD_GROUPS_SCHEMA = 1;

export function migrateSquadGroups(players, coach = null) {
  if (!Array.isArray(players)) return { migrated: false, changed: false };
  const hasCoach = Boolean(coach && typeof coach === "object");
  const stamp = hasCoach ? Number(coach.squadGroupsSchema) || 0 : 0;
  const missing = players.some(
    (p) => p && p.group !== GROUP_PRINCIPAL && p.group !== GROUP_B,
  );

  if (hasCoach && stamp >= SQUAD_GROUPS_SCHEMA) {
    let changed = false;
    if (missing) {
      for (const p of players) {
        if (p && p.group !== GROUP_PRINCIPAL && p.group !== GROUP_B) {
          p.group = GROUP_B;
          changed = true;
        }
      }
    }
    if (enforcePrincipalCap(players)) changed = true;
    return { migrated: changed, changed };
  }

  if (!hasCoach && !missing) {
    const looksUnorganized =
      players.length > 0 && countPrincipal(players) === 0;
    if (!looksUnorganized) {
      const changed = enforcePrincipalCap(players);
      return { migrated: changed, changed };
    }
  }

  organizeSquadGroups(players);
  if (hasCoach) coach.squadGroupsSchema = SQUAD_GROUPS_SCHEMA;
  return { migrated: true, changed: true };
}

function reassignStatusByIndex(players) {
  players.forEach((p, idx) => {
    if (p) p.status = idx < 11 ? "titular" : "reserva";
  });
}

export function demotePlayer(players, player) {
  if (!Array.isArray(players) || !player) return { ok: false, reason: "not-found" };
  const idx = players.indexOf(player);
  if (idx === -1) return { ok: false, reason: "not-found" };
  if (player.group === GROUP_B) return { ok: false, reason: "already-b" };
  player.group = GROUP_B;

  let replacement = null;
  if (idx < 11) {
    const pos = primaryPosition(player);
    const line = positionLine(pos);
    const candidates = players
      .map((p, i) => ({ p, i }))
      .filter(
        ({ p, i }) =>
          p &&
          i >= 11 &&
          p.group === GROUP_PRINCIPAL &&
          p.matchStatus !== "red" &&
          p.matchStatus !== "injury",
      );
    candidates.sort((a, b) => {
      const aSamePos = primaryPosition(a.p) === pos ? 0 : 1;
      const bSamePos = primaryPosition(b.p) === pos ? 0 : 1;
      if (aSamePos !== bSamePos) return aSamePos - bSamePos;
      const aSameLine =
        positionLine(primaryPosition(a.p)) === line ? 0 : 1;
      const bSameLine =
        positionLine(primaryPosition(b.p)) === line ? 0 : 1;
      if (aSameLine !== bSameLine) return aSameLine - bSameLine;
      return comparePlayers(a.p, b.p);
    });
    const best = candidates[0];
    if (best) {
      replacement = best.p;
      [players[idx], players[best.i]] = [players[best.i], players[idx]];
    } else {
      players.splice(idx, 1);
      players.push(player);
    }
  }
  reassignStatusByIndex(players);
  if (idx < 11) ensureTitularesPrincipal(players);
  return { ok: true, replacement };
}

export function promotePlayer(players, player, swapOut = null) {
  if (!Array.isArray(players) || !player || !players.includes(player)) {
    return { ok: false, reason: "not-found" };
  }
  if (player.group === GROUP_PRINCIPAL) return { ok: true, swappedOut: null };
  let swappedOut = null;
  if (countPrincipal(players) >= PRINCIPAL_MAX) {
    if (
      !swapOut ||
      swapOut === player ||
      swapOut.group !== GROUP_PRINCIPAL ||
      !players.includes(swapOut)
    ) {
      return { ok: false, reason: "principal-full" };
    }
    const demoted = demotePlayer(players, swapOut);
    if (!demoted.ok) return { ok: false, reason: "principal-full" };
    swappedOut = swapOut;
  }
  player.group = GROUP_PRINCIPAL;
  return { ok: true, swappedOut };
}

export function suggestSwapOut(players, player) {
  if (!Array.isArray(players) || !player) return null;
  const reservas = players.filter(
    (p) => p && p !== player && p.status !== "titular" && p.group === GROUP_PRINCIPAL,
  );
  const pool = reservas.length > 0
    ? reservas
    : players.filter(
        (p) => p && p !== player && p.group === GROUP_PRINCIPAL,
      );
  if (pool.length === 0) return null;
  const sorted = [...pool].sort(comparePlayers);
  const line = positionLine(primaryPosition(player));
  const sameLine = sorted.filter(
    (p) => positionLine(primaryPosition(p)) === line,
  );
  const candidates = sameLine.length > 0 ? sameLine : sorted;
  return candidates[candidates.length - 1];
}

export function eligibleStarters(players) {
  if (!Array.isArray(players)) return [];
  return players
    .filter((p) => p && p.status === "titular" && !isGroupB(p))
    .slice(0, 11);
}

export function eligibleBench(players) {
  if (!Array.isArray(players)) return [];
  return players
    .filter(
      (p) =>
        p &&
        p.status === "reserva" &&
        !isGroupB(p) &&
        p.matchStatus !== "red" &&
        p.matchStatus !== "injury",
    )
    .slice(0, BENCH_MAX);
}
