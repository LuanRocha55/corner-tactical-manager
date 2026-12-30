// Contas da tela Seleções, sem DOM e sem gravação: lista sugerida, os 11 pelo melhor,
// avisos e força. A partida usa as mesmas funções, então a tela mostra o que vai a campo.
import { calculateMatchPowers, getTacticalPositions, rivalPlan } from "../simulation/simTactics.js";
import { chanceProbabilities, getRole, normalizePos, shotGoalChance, slotEfficiency } from "../match/matchTactics.js";
import { isGoalkeeper } from "../core/appUtils.js";

export const LIST_SIZE = 23;
export const MIN_KEEPERS = 2;

export const keyOf = (p) => p?.poolKey || p?.id;
export const mainPos = (p) => normalizePos(p?.aptitude?.[0] || "MC");
export const ovrOf = (p) => Math.round(Number(p?.ovr ?? p?.rating) || 0);
export const fitAt = (p, zone) => slotEfficiency(p, zone).efficiency;
export const ovrAt = (p, zone) => Math.round(ovrOf(p) * fitAt(p, zone));
export const isInjured = (p) => p?.matchStatus === "injury";

/** Estilos da seleção: os da Prancheta e o equilibrado, que não mexe na força. */
export const NATIONAL_STYLES = [
  ["balanced", "Equilibrado", "Sem mudança na força"],
  ["possession", "Posse", "Controle +30%"],
  ["contra ataque", "Contra-ataque", "Defesa +15%, ataque +8%"],
  ["ataque total", "Ataque total", "Ataque +25%, defesa −22%"],
  ["retranca", "Retranca", "Defesa +25%, ataque −22%"],
];
export const styleLabel = (style) => NATIONAL_STYLES.find(([k]) => k === style)?.[1] || "";

const LINES = { GOL: "GOL", ZE: "DEF", ZD: "DEF", LE: "DEF", LD: "DEF", PE: "ATA", PD: "ATA", SA: "ATA", CA: "ATA" };
export const lineOf = (pos) => LINES[normalizePos(pos)] || "MEI";

// Quantos de cada função o auxiliar chama: 3 goleiros, 2 por lateral, 4 zagueiros, 4 volantes
// ou meias centrais, 2 meias ofensivos, 4 abertos e 2 centroavantes.
const QUOTAS = [
  [3, ["GOL"]], [2, ["LD"]], [2, ["LE"]], [4, ["ZE", "ZD"]], [4, ["VOL", "MC"]],
  [2, ["MEI"]], [4, ["ME", "MD", "PE", "PD"]], [2, ["CA", "SA"]],
];

/** Os 23 do auxiliar: os melhores de cada função; sem gente da função, quem também joga nela. */
export function suggestList(pool) {
  const sorted = (pool || []).filter((p) => p && !isInjured(p)).sort((a, b) => ovrOf(b) - ovrOf(a));
  const picked = new Set();
  const need = QUOTAS.map(([n]) => n);
  const take = (i, ok) => {
    for (const p of sorted) {
      if (need[i] <= 0) break;
      if (picked.has(p) || !ok(p)) continue;
      picked.add(p);
      need[i]--;
    }
  };
  QUOTAS.forEach(([, zones], i) => take(i, (p) => zones.includes(mainPos(p))));
  QUOTAS.forEach(([, zones], i) => {
    if (i > 0) take(i, (p) => !isGoalkeeper(p) && (p.aptitude || []).some((a) => zones.includes(normalizePos(a))));
  });
  for (const keepers of [false, true]) {
    for (const p of sorted) {
      if (picked.size >= LIST_SIZE) break;
      if (!picked.has(p) && isGoalkeeper(p) === keepers) picked.add(p);
    }
  }
  return sorted.filter((p) => picked.has(p));
}

/** Os 11 na ordem das vagas, com a maior soma de OVR x rendimento. slots: [{ pos }]. */
export function bestXI(slots, players) {
  const pool = (players || []).filter((p) => p && !isInjured(p));
  // Goleiro na linha (ou o contrário) só entra se não houver mais ninguém.
  const value = (p, i) => {
    if (!p) return 0;
    const zone = normalizePos(slots[i].pos);
    if ((zone === "GOL") !== isGoalkeeper(p)) return -1000 + ovrOf(p) / 100;
    return ovrOf(p) * fitAt(p, zone) + (mainPos(p) === zone ? 0.01 : 0);
  };
  const xi = new Array(slots.length).fill(null);
  const free = new Set(pool);
  const open = new Set(slots.map((_, i) => i));
  while (open.size && free.size) {
    let best = null;
    for (const i of open) for (const p of free) {
      const v = value(p, i);
      if (!best || v > best.v) best = { i, p, v };
    }
    xi[best.i] = best.p;
    open.delete(best.i);
    free.delete(best.p);
  }
  // Troca vagas e reservas enquanto a soma subir.
  const n = slots.length;
  for (let better = true, guard = 0; better && guard < 50; guard++) {
    better = false;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      if (value(xi[b], a) + value(xi[a], b) > value(xi[a], a) + value(xi[b], b) + 1e-6) {
        [xi[a], xi[b]] = [xi[b], xi[a]];
        better = true;
      }
    }
    for (let a = 0; a < n; a++) for (const p of pool) {
      if (xi.includes(p)) continue;
      if (value(p, a) > value(xi[a], a) + 1e-6) {
        xi[a] = p;
        better = true;
        continue;
      }
      for (let b = 0; b < n; b++) {
        if (b === a || value(p, b) + value(xi[b], a) <= value(xi[a], a) + value(xi[b], b) + 1e-6) continue;
        xi[a] = xi[b];
        xi[b] = p;
        better = true;
        break;
      }
    }
  }
  return xi;
}

// Formações das outras seleções: cada uma usa a que melhor aproveita os 23 dela.
const NATION_FORMATIONS = ["4-3-3", "4-2-3-1", "4-4-2", "3-5-2"];

/** { formation, starters }: a formação em que os 11 da lista rendem mais. */
export function bestShape(players) {
  let best = null;
  for (const formation of NATION_FORMATIONS) {
    const slots = getTacticalPositions(formation);
    const starters = bestXI(slots, players);
    const total = starters.reduce((s, p, i) => s + (p ? ovrOf(p) * fitAt(p, slots[i].pos) : 0), 0);
    if (!best || total > best.total + 0.5) best = { formation, starters, total };
  }
  return best;
}

export const averageOvr = (xi) => {
  const on = (xi || []).filter(Boolean);
  return on.length ? Math.round(on.reduce((s, p) => s + ovrOf(p), 0) / on.length) : 0;
};

/** Capitão escolhido, se estiver em campo; senão o titular de maior OVR. */
export function captainKey(xi, chosen) {
  const on = (xi || []).filter(Boolean);
  if (on.some((p) => keyOf(p) === chosen)) return chosen;
  return keyOf([...on].sort((a, b) => ovrOf(b) - ovrOf(a))[0]) ?? null;
}

/** Reserva para a vaga de quem saiu dos 11 salvos: mesma posição, depois mesma função, depois o melhor. */
function replacementFor(gone, bench) {
  const pos = gone?.aptitude?.[0];
  const keeper = gone ? isGoalkeeper(gone) : false;
  const pool = bench.filter((p) => isGoalkeeper(p) === keeper).sort((a, b) => ovrOf(b) - ovrOf(a));
  return pool.find((p) => p.aptitude?.[0] === pos) || pool.find((p) => p.aptitude?.includes(pos)) || pool[0] || null;
}

/** Id do convocado na partida: o do clube, ou a chave do país. */
export const matchId = (p) => (p.isClubPlayer ? p.id : p.poolKey || p.id);

/**
 * Os 23 disponíveis e os 11 da seleção do usuário, como a partida e a tela Seleções
 * mostram: os salvos, trocando só quem saiu da lista ou se machucou nesta janela; sem nada
 * salvo, os 11 pelo melhor. starters vem sempre na ordem das vagas.
 * formations: posições arrastadas salvas no Banco, no formato da Prancheta.
 */
export function nationalLineup(pack, intlData, code, formation) {
  const win = intlData?.fifaWindow;
  const duty = win && !win.closed ? win.duty : null;
  const hurt = duty?.code === code ? (p) => Boolean(duty.players[matchId(p)]?.injuredOn) : () => false;
  const squad23 = pack.squad23.filter((p) => !hurt(p));
  const board = intlData?.userSlots?.[code];
  const formations = board?.formation === formation && board.slots?.length === 11 ? { [formation]: board.slots } : {};
  const slots = getTacticalPositions(formation, formations);
  const keys = intlData?.userLineups?.[code];
  let starters = null;
  if (Array.isArray(keys) && keys.length === 11) {
    const everyone = new Map([...(pack.pool || []), ...pack.squad23].map((p) => [p.poolKey, p]));
    const bench = squad23.filter((p) => !keys.includes(p.poolKey));
    // Quem saiu do arquivo não está no pool: a posição dele vem do que foi salvo.
    const savedPos = intlData.userLineupPos?.[code] || [];
    const xi = keys.map((k, i) => {
      const mine = squad23.find((p) => p.poolKey === k);
      if (mine) return mine;
      const sub = replacementFor(everyone.get(k) || (savedPos[i] && { aptitude: [savedPos[i]] }), bench);
      if (sub) bench.splice(bench.indexOf(sub), 1);
      return sub;
    });
    const complete = xi.every(Boolean) && xi.filter((p) => isGoalkeeper(p)).length === 1;
    const inOrder = Boolean(formations[formation]) || intlData.userLineupForm?.[code] === formation;
    if (complete) starters = inOrder ? xi : bestXI(slots, xi);
  }
  if (!starters) starters = bestXI(slots, squad23).filter(Boolean);
  return {
    squad23,
    starters,
    slots,
    formations,
    avgOvr: averageOvr(starters),
    captain: captainKey(starters, intlData?.userCaptain?.[code]),
    style: intlData?.userStyle?.[code] || "balanced",
  };
}

// ---------------------------------------------------------------- Mudanças nos 11

/** Troca a vaga: `key` entra na vaga; se já era titular, os dois trocam de lugar. */
export function putInSlot(keys, slot, key) {
  const next = [...keys];
  const from = next.indexOf(key);
  if (from >= 0) next[from] = next[slot];
  next[slot] = key;
  return next;
}

/** Quem cobre melhor a vaga entre os disponíveis; goleiro só no gol. */
export function coverFor(zone, players) {
  const keeper = normalizePos(zone) === "GOL";
  return (players || [])
    .filter((p) => p && !isInjured(p) && isGoalkeeper(p) === keeper)
    .sort((a, b) => ovrOf(b) * fitAt(b, zone) - ovrOf(a) * fitAt(a, zone))[0] || null;
}

// ---------------------------------------------------------------- Lista

export const keepersIn = (list) => (list || []).filter((p) => isGoalkeeper(p)).length;
export const canSendList = (list) => (list || []).length === LIST_SIZE && keepersIn(list) >= MIN_KEEPERS;

/** Avisos da lista, do mais grave ao mais leve: [{ kind, tone, player?, zone?, cover?, count?, out? }]. */
export function listWarnings(list, pool) {
  const out = [];
  const have = new Set(list.map(keyOf));
  if (list.length < LIST_SIZE) out.push({ kind: "missing", tone: "action", count: LIST_SIZE - list.length });
  if (keepersIn(list) < MIN_KEEPERS) out.push({ kind: "keepers", tone: "danger" });
  list.filter(isInjured).forEach((player) => out.push({ kind: "injury", tone: "warn", player }));
  for (const zone of ["LE", "LD"]) {
    if (list.some((p) => mainPos(p) === zone)) continue;
    const cover = list.filter((p) => p.aptitude?.includes(zone)).sort((a, b) => ovrOf(b) - ovrOf(a))[0] || null;
    out.push({ kind: "side", tone: "muted", zone, cover });
  }
  const best = pool.filter((p) => !have.has(keyOf(p)) && !isInjured(p)).sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, 2);
  if (best.length) out.push({ kind: "best", tone: "muted", out: best });
  return out;
}

// ---------------------------------------------------------------- Força

// Quem finaliza na partida: 70% atacantes e meias ofensivos, 20% meio, 10% defesa.
const SHOOTERS = [[0.7, ["CA", "SA", "PE", "PD", "MEI"]], [0.2, ["MC", "ME", "MD", "VOL"]], [0.1, ["ZE", "ZD", "LE", "LD"]]];

function goalChance(attackers, keeper) {
  const reflex = keeper?.stats?.ref || 40;
  let sum = 0;
  let weight = 0;
  for (const [w, zones] of SHOOTERS) {
    const group = attackers.filter((p) => zones.includes(mainPos(p)));
    if (!group.length) continue;
    const avg = group.reduce((s, p) => s + shotGoalChance(p.stats?.fin || p.stats?.sho || 50, reflex, p.currentStamina ?? 100), 0) / group.length;
    sum += avg * w;
    weight += w;
  }
  return weight ? sum / weight : 0;
}

// O relógio da partida anda de 2 a 4 minutos por lance: cerca de 30 lances em 90 minutos.
const MATCH_TICKS = 30;

/** Os dois times como a partida os vê: força, plano do rival e gols esperados no apito inicial. */
export function compareTeams({ xi, formation, formations = null, style, rivalXI, venue = 1, rivalAtHome = false, neutral = false, rivalFormation = null }) {
  const mine = calculateMatchPowers(xi, formation, style, formations);
  const rivals = (rivalXI || []).filter(Boolean);
  const plan = rivalPlan(rivals, xi.filter(Boolean), { rivalAtHome, neutral, formation: rivalFormation });
  const theirs = calculateMatchPowers(plan.order.map((i) => rivals[i]), plan.formation, plan.style);
  const chance = chanceProbabilities(mine, theirs, venue);
  const team = xi.filter(Boolean);
  const goals = (share, attackers, defenders) => (share / 100) * MATCH_TICKS * (goalChance(attackers, defenders.find((p) => isGoalkeeper(p))) / 100);
  return {
    mine,
    theirs,
    plan,
    goals: { mine: goals(chance.home, team, rivals), theirs: goals(chance.away, rivals, team) },
  };
}

export const roleOf = (zone) => getRole(normalizePos(zone));
