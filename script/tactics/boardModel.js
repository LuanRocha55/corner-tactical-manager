// Contas da Prancheta, sem DOM. Tudo que a tela mostra de força sai das mesmas funções da
// partida (calculateMatchPowers e slotEfficiency): aqui não há regra de jogo própria.
import { calculateMatchPowers, STYLE_STAMINA_DRAIN } from "../simulation/simTactics.js";
import { slotEfficiency, getRole, normalizePos, getTacticsModifiers } from "../match/matchTactics.js";
import { getEfootballPosition } from "./pitchTactics.js";
import { getEffectiveOvr, getFormMatchFactor } from "../core/appUtils.js";
import { positionLine } from "../core/squadGroups.js";
import { matchDayEnergy } from "../core/energy.js";

export const mainPos = (p) => normalizePos(p?.aptitude?.[0] || "MC");
export const zoneOf = (slot) => getEfootballPosition(Number(slot?.t ?? 50), Number(slot?.l ?? 50));
export const roleOf = (zone) => getRole(normalizePos(zone));
export const fitAt = (p, zone) => slotEfficiency(p, zone).efficiency;
export const isOut = (p) => p?.matchStatus === "red" || p?.matchStatus === "injury";
/** Energia no dia do próximo jogo: a que entra em campo, já com o descanso que falta. */
export const energyOf = (p) => matchDayEnergy(p);
export const ovrOf = (p) => Math.round(getEffectiveOvr(p));
/** OVR na vaga: o número do campo. */
export const ovrAt = (p, zone) => Math.round(getEffectiveOvr(p) * fitAt(p, zone));
export const physicalFactor = (p) => 0.5 + Math.max(5, energyOf(p)) / 200;
export const formFactor = (p) => getFormMatchFactor(p?.form);

/** Pé certo na defesa (o motor dá +1,5% de defesa e +2% de meio); null onde o pé não conta. */
export function footFits(p, zone) {
  const left = zone === "ZE" || zone === "LE";
  const right = zone === "ZD" || zone === "LD";
  if ((!left && !right) || !p?.foot) return null;
  return p.foot === "Ambidestro" || p.foot === (left ? "Canhoto" : "Destro");
}

/** Força do time com a energia de hoje, pela conta da partida. */
export function boardPowers(xi, slots, style) {
  const players = xi.map((p) => (p ? { ...p, currentStamina: energyOf(p) } : null));
  return calculateMatchPowers(players, "board", style, { board: slots });
}

export const powerTotal = (w) => w.atk + w.def + w.control;

const withPlayer = (xi, slot, player) => xi.map((p, i) => (i === slot ? player : p));

/** Reservas que mais aumentam a força do time na vaga, do melhor para o pior. */
export function bestForSlot(xi, slots, style, slot, reserves, limit = 3) {
  return reserves
    .filter((r) => !isOut(r))
    .map((player) => ({ player, powers: boardPowers(withPlayer(xi, slot, player), slots, style) }))
    .sort((a, b) => powerTotal(b.powers) - powerTotal(a.powers))
    .slice(0, limit);
}

/** Vagas onde o reserva entra melhor; só as da posição ou da linha dele, se houver alguma. */
export function bestSlotsFor(xi, slots, style, player, limit = 3) {
  const all = slots
    .map((s, slot) => ({
      slot,
      fit: fitAt(player, zoneOf(s)),
      powers: boardPowers(withPlayer(xi, slot, player), slots, style),
    }))
    .sort((a, b) => powerTotal(b.powers) - powerTotal(a.powers));
  const near = all.filter((c) => c.fit >= 0.85);
  return (near.length ? near : all).slice(0, limit);
}

/** Quem do Time B pode subir no lugar de um lesionado ou suspenso: mesma linha, pelo rendimento. */
export function risersFor(player, teamB, limit = 2) {
  const pos = mainPos(player);
  const line = positionLine(pos);
  const free = teamB.filter((b) => !isOut(b));
  const same = free.filter((b) => positionLine(mainPos(b)) === line);
  const yieldAt = (b) => getEffectiveOvr(b) * fitAt(b, pos);
  return (same.length ? same : free)
    .sort((a, b) => yieldAt(b) - yieldAt(a) || getEffectiveOvr(b) - getEffectiveOvr(a))
    .slice(0, limit);
}

/** Avisos dos titulares, do mais grave ao mais leve. */
export function boardAlerts(xi, slots) {
  const list = [];
  xi.forEach((player, i) => {
    if (!player) return;
    const zone = zoneOf(slots[i]);
    const fit = fitAt(player, zone);
    const energy = energyOf(player);
    if (isOut(player)) list.push({ rank: 0, kind: "out", player, zone });
    if (fit < 1) list.push({ rank: 1, kind: "position", player, zone, fit });
    if (energy < 70) list.push({ rank: 2, kind: "energy", player, zone, energy });
    if (footFits(player, zone) === false) list.push({ rank: 3, kind: "foot", player, zone });
  });
  return list.sort((a, b) => a.rank - b.rank);
}

/** Chances dos dois lados e cansaço, com formação, estilo, postura, pressão e ritmo juntos. */
export function boardTempo(powers, style, tactics) {
  const mods = getTacticsModifiers(tactics);
  return {
    own: powers.chanceMod * mods.ownChance,
    rival: powers.awayChanceMod * mods.oppChance,
    drain: (STYLE_STAMINA_DRAIN[style] ?? 1) * mods.staminaDrain,
  };
}

/** Estrelas na liga: 3 é a média dos outros clubes e cada meia estrela vale 1,5 de OVR. */
export function leagueStars(teamOvr, leagueOvr) {
  if (!(teamOvr > 0) || !(leagueOvr > 0)) return null;
  return Math.max(0.5, Math.min(5, 3 + Math.round((teamOvr - leagueOvr) / 1.5) * 0.5));
}

const outfieldStat = {
  VEL: (s) => s.vel ?? s.spd ?? s.pac,
  FIN: (s) => s.fin ?? s.sho,
  PAS: (s) => s.pas,
  DRI: (s) => s.dri,
  DEF: (s) => s.def ?? s.mar,
  FÍS: (s) => s.fis ?? s.phy,
};

/** Média de cada atributo dos titulares de linha, para o radar. */
export function teamAttributes(xi, slots) {
  const field = xi.filter((p, i) => p && roleOf(zoneOf(slots[i])) !== "gk");
  if (!field.length) return [];
  return Object.entries(outfieldStat).map(([label, read]) => ({
    label,
    val: Math.round(field.reduce((sum, p) => sum + (Number(read(p.stats || {})) || 50), 0) / field.length),
  }));
}

/** Bônus de estilo e de formação, como o motor aplica; `on` diz se está valendo. */
export function boardModifiers(powers, style) {
  const { counts, avgSpeed } = powers;
  const have = (n, one, many) => `Você tem ${n} ${n === 1 ? one : many} neste desenho.`;
  const list = [];
  if (style === "possession") list.push({ text: "Posse: meio +30%", on: true });
  if (style === "contra ataque") {
    list.push({ text: "Contra-ataque: defesa +15% e ataque +8%", on: true });
    list.push({
      text: "Atacantes rápidos: chances +25%",
      on: avgSpeed > 75,
      why: `Velocidade média dos atacantes: ${Math.round(avgSpeed)}. O bônus vale acima de 75.`,
    });
  }
  if (style === "ataque total") list.push({ text: "Ataque total: ataque +25%, defesa −22%", on: true });
  if (style === "retranca") list.push({ text: "Retranca: defesa +25%, ataque −22%", on: true });
  list.push({ text: "2+ volantes: defesa +8%", on: counts.vol >= 2, why: have(counts.vol, "volante", "volantes") });
  list.push({ text: "3+ atacantes: chances +8%", on: counts.atk >= 3, why: have(counts.atk, "atacante", "atacantes") });
  list.push({ text: "4+ meias: meio +10%", on: counts.mid >= 4, why: have(counts.mid, "meia", "meias") });
  return list;
}

// ---------------------------------------------------------------- Desenho da formação

/** Desenho padrão: o da formação do jogo ou, numa tática sua, o de quando foi salva. */
export function baseSlots(slots, defaults) {
  if (Array.isArray(defaults) && defaults.length === slots.length)
    return defaults.map(({ t, l }) => ({ t, l }));
  return slots.map((s) => ({ t: s.bt ?? s.t, l: s.bl ?? s.l }));
}

export function isAltered(slots, defaults) {
  const base = baseSlots(slots, defaults);
  return slots.some((s, i) => Number(s.t) !== Number(base[i].t) || Number(s.l) !== Number(base[i].l));
}

/** Muda uma vaga de lugar guardando o ponto de partida (bt/bl) para o Arrumar. */
export function moveSlot(slots, index, { t, l }) {
  const s = slots[index];
  if (!s) return;
  s.bt ??= s.t;
  s.bl ??= s.l;
  s.t = t;
  s.l = l;
}

/** "4-3-3 (1)", "4-3-3 (2)"…: o primeiro nome livre a partir da formação atual. */
export function nextTacticName(current, taken) {
  const stem = String(current || "4-3-3").replace(/ \(\d+\)$/, "");
  let n = 1;
  while (Object.hasOwn(taken, `${stem} (${n})`)) n++;
  return `${stem} (${n})`;
}

// ---------------------------------------------------------------- Nomes curtos

const PARTICLES = new Set(["da", "de", "do", "das", "dos", "di", "del", "della", "van", "von", "der", "den", "ter", "la", "le", "el", "al", "mac"]);
const SUFFIXES = new Set(["júnior", "junior", "jr", "jr.", "filho", "neto", "ii", "iii"]);

// Segundo nome próprio, comum no Brasil: "Paulo Henrique" vira "P. Henrique", não "Henrique".
const GIVEN = new Set(["henrique", "gabriel", "miguel", "luis", "luiz", "eduardo", "vitor", "victor", "guilherme", "gustavo", "felipe", "césar", "cesar", "augusto", "roberto", "ricardo", "carlos", "josé", "pedro", "paulo", "antônio", "marcos", "rafael", "matheus", "lucas"]);

function surnameOf(name) {
  const parts = String(name || "").trim().split(/\s+/);
  if (parts.length < 2) return parts[0] || "";
  let start = parts.length - 1;
  if (SUFFIXES.has(parts[start].toLowerCase()) && start > 1) start--;
  while (start > 1 && PARTICLES.has(parts[start - 1].toLowerCase())) start--;
  return parts.slice(start).join(" ");
}

/** Nome que cabe no círculo: inteiro até 10 letras, senão o sobrenome, com inicial se repetir. */
export function shortNames(players) {
  const count = new Map();
  const list = players.filter(Boolean);
  list.forEach((p) => {
    const last = surnameOf(p.name);
    count.set(last, (count.get(last) || 0) + 1);
  });
  return new Map(
    list.map((p) => {
      const full = String(p.name || "").trim();
      if (full.length <= 10) return [p.id, full];
      const last = surnameOf(full);
      const ambiguous = count.get(last) > 1 || GIVEN.has(last.toLowerCase());
      return [p.id, ambiguous && last !== full ? `${full[0]}. ${last}` : last];
    }),
  );
}
